import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Credential } from '../credentials.ts';

const stored = vi.hoisted(() => ({
  cred: undefined as Credential | undefined,
}));
vi.mock('../credentials.ts', () => ({
  getCredential: () => stored.cred,
  setCredential: (c: Credential) => {
    stored.cred = c;
  },
}));

const refreshMock = vi.hoisted(() => vi.fn());
vi.mock('../providers/github.ts', async (orig) => ({
  ...(await orig<typeof import('../providers/github.ts')>()),
  githubClientId: () => 'Iv1.test',
  refreshAccessToken: refreshMock,
}));

import { resolveAuth, resolveToken } from '../auth-token.ts';
import { DeviceFlowError } from '../providers/github.ts';
import { LyError } from '../store.ts';

const NOW = 1_000_000_000;
const HOUR = 3_600_000;
const now = () => NOW;

const device = (over: Partial<Credential> = {}): Credential =>
  ({
    provider: 'github',
    host: 'github.com',
    kind: 'device',
    accessToken: 'ghu_old',
    expiresAt: NOW + 8 * HOUR,
    refreshToken: 'ghr_old',
    refreshTokenExpiresAt: NOW + 1000 * HOUR,
    ...over,
  }) as Credential;

beforeEach(() => {
  stored.cred = undefined;
  refreshMock.mockReset();
});

describe('resolveToken', () => {
  it('throws LyError when not logged in', async () => {
    await expect(resolveToken(now)).rejects.toBeInstanceOf(LyError);
  });

  it('returns a PAT as-is', async () => {
    stored.cred = {
      provider: 'github',
      host: 'github.com',
      kind: 'pat',
      token: 'ghp_x',
    };
    await expect(resolveToken(now)).resolves.toBe('ghp_x');
  });

  it('returns a device token that is not near expiry', async () => {
    stored.cred = device();
    await expect(resolveToken(now)).resolves.toBe('ghu_old');
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('returns a non-expiring device token without refreshing', async () => {
    stored.cred = device({ expiresAt: undefined, refreshToken: undefined });
    await expect(resolveToken(now)).resolves.toBe('ghu_old');
  });

  it('renews a token about to expire and saves the rotated pair', async () => {
    stored.cred = device({ expiresAt: NOW + 60_000 });
    refreshMock.mockResolvedValueOnce({
      accessToken: 'ghu_new',
      expiresAt: NOW + 8 * HOUR,
      refreshToken: 'ghr_new',
      refreshTokenExpiresAt: NOW + 2000 * HOUR,
    });

    await expect(resolveToken(now)).resolves.toBe('ghu_new');
    expect(refreshMock).toHaveBeenCalledWith('Iv1.test', 'ghr_old', now);
    expect(stored.cred).toMatchObject({
      kind: 'device',
      accessToken: 'ghu_new',
      refreshToken: 'ghr_new',
    });
  });

  it('asks for a new login when the refresh token has expired', async () => {
    stored.cred = device({
      expiresAt: NOW - HOUR,
      refreshTokenExpiresAt: NOW - 1,
    });
    await expect(resolveToken(now)).rejects.toThrow(/ly auth login/);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('asks for a new login when GitHub rejects the refresh token', async () => {
    stored.cred = device({ expiresAt: NOW - HOUR });
    refreshMock.mockRejectedValueOnce(
      new DeviceFlowError('bad', 'bad_refresh_token'),
    );
    await expect(resolveToken(now)).rejects.toBeInstanceOf(LyError);
  });

  it('uses the pair another process saved when it lost the refresh race', async () => {
    stored.cred = device({ expiresAt: NOW - HOUR });
    refreshMock.mockImplementationOnce(async () => {
      // Another ly process rotates the pair while this refresh is in flight.
      stored.cred = device({
        accessToken: 'ghu_other',
        refreshToken: 'ghr_other',
      });
      throw new DeviceFlowError('bad', 'bad_refresh_token');
    });
    await expect(resolveToken(now)).resolves.toBe('ghu_other');
  });

  it('does not restore a credential that was logged out during renewal', async () => {
    stored.cred = device({ expiresAt: NOW - HOUR });
    refreshMock.mockImplementationOnce(async () => {
      stored.cred = undefined;
      return { accessToken: 'ghu_new', refreshToken: 'ghr_new' };
    });
    await expect(resolveToken(now)).rejects.toThrow(/Not logged in/);
    expect(stored.cred).toBeUndefined();
  });

  it('keeps a new login made during renewal', async () => {
    stored.cred = device({ expiresAt: NOW - HOUR });
    refreshMock.mockImplementationOnce(async () => {
      stored.cred = {
        provider: 'github',
        host: 'github.com',
        kind: 'pat',
        token: 'ghp_new_login',
      };
      return { accessToken: 'ghu_new', refreshToken: 'ghr_new' };
    });
    await expect(resolveToken(now)).resolves.toBe('ghp_new_login');
    expect(stored.cred).toMatchObject({ kind: 'pat', token: 'ghp_new_login' });
  });

  it('renews with the App that issued the token', async () => {
    stored.cred = device({ expiresAt: NOW - HOUR, clientId: 'Iv1.dev' });
    refreshMock.mockResolvedValueOnce({
      accessToken: 'ghu_new',
      refreshToken: 'ghr_new',
    });
    await resolveToken(now);
    expect(refreshMock).toHaveBeenCalledWith('Iv1.dev', 'ghr_old', now);
    expect(stored.cred).toMatchObject({ clientId: 'Iv1.dev' });
  });
});

describe('resolveAuth', () => {
  it('pairs the token with the credential it came from', async () => {
    stored.cred = device();
    await expect(resolveAuth(now)).resolves.toEqual({
      token: 'ghu_old',
      credential: device(),
    });
  });

  it('returns the renewed credential, not the one it started from', async () => {
    stored.cred = device({ expiresAt: NOW + 60_000 });
    refreshMock.mockResolvedValueOnce({
      accessToken: 'ghu_new',
      expiresAt: NOW + 8 * HOUR,
      refreshToken: 'ghr_new',
    });
    const { token, credential } = await resolveAuth(now);
    expect(token).toBe('ghu_new');
    expect(credential).toMatchObject({
      accessToken: 'ghu_new',
      expiresAt: NOW + 8 * HOUR,
    });
  });

  it('returns the credential a new login saved during renewal', async () => {
    stored.cred = device({ expiresAt: NOW - HOUR });
    const pat: Credential = {
      provider: 'github',
      host: 'github.com',
      kind: 'pat',
      token: 'ghp_new_login',
    };
    refreshMock.mockImplementationOnce(async () => {
      stored.cred = pat;
      return { accessToken: 'ghu_new', refreshToken: 'ghr_new' };
    });
    await expect(resolveAuth(now)).resolves.toEqual({
      token: 'ghp_new_login',
      credential: pat,
    });
  });
});
