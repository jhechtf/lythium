import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('undici', () => ({ fetch: fetchMock }));

import {
  appAccess,
  DeviceFlowError,
  pollForToken,
  refreshAccessToken,
  requestDeviceCode,
} from '../providers/github.ts';

const json = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

function formOf(call: unknown[]): Record<string, string> {
  const init = call[1] as { body: string };
  return Object.fromEntries(new URLSearchParams(init.body));
}

const code = {
  deviceCode: 'dev-123',
  userCode: 'ABCD-1234',
  verificationUri: 'https://github.com/login/device',
  expiresIn: 900,
  interval: 5,
};

// Fake clock advanced by the sleeps, so polling runs instantly.
function fakeClock(start = 1_000_000) {
  let t = start;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
  };
}

beforeEach(() => fetchMock.mockReset());

describe('requestDeviceCode', () => {
  it('posts the client id and maps the response', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        device_code: 'dev-123',
        user_code: 'ABCD-1234',
        verification_uri: 'https://github.com/login/device',
        expires_in: 900,
        interval: 5,
      }),
    );

    await expect(requestDeviceCode('Iv1.test')).resolves.toEqual(code);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://github.com/login/device/code',
    );
    expect(formOf(fetchMock.mock.calls[0])).toEqual({ client_id: 'Iv1.test' });
  });

  it('throws when device flow is disabled on the app', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: 'device_flow_disabled', error_description: 'Disabled' }),
    );
    await expect(requestDeviceCode('Iv1.test')).rejects.toMatchObject({
      code: 'device_flow_disabled',
    });
  });
});

describe('pollForToken', () => {
  it('waits through pending and slow_down, then returns the token set', async () => {
    const clock = fakeClock();
    fetchMock
      .mockResolvedValueOnce(json({ error: 'authorization_pending' }))
      .mockResolvedValueOnce(json({ error: 'slow_down', interval: 10 }))
      .mockResolvedValueOnce(
        json({
          access_token: 'ghu_access',
          expires_in: 28800,
          refresh_token: 'ghr_refresh',
          refresh_token_expires_in: 15897600,
        }),
      );

    const tokens = await pollForToken('Iv1.test', code, clock);

    // Polling slows to GitHub's new interval after slow_down.
    expect(clock.sleeps).toEqual([5000, 5000, 10000]);
    expect(tokens).toEqual({
      accessToken: 'ghu_access',
      expiresAt: clock.now() + 28800 * 1000,
      refreshToken: 'ghr_refresh',
      refreshTokenExpiresAt: clock.now() + 15897600 * 1000,
    });
    expect(formOf(fetchMock.mock.calls[0])).toEqual({
      client_id: 'Iv1.test',
      device_code: 'dev-123',
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });
  });

  it('adds 5s when slow_down carries no interval', async () => {
    const clock = fakeClock();
    fetchMock
      .mockResolvedValueOnce(json({ error: 'slow_down' }))
      .mockResolvedValueOnce(json({ access_token: 'ghu_access' }));

    const tokens = await pollForToken('Iv1.test', code, clock);
    expect(clock.sleeps).toEqual([5000, 10000]);
    // Token expiration off: no expiry or refresh token.
    expect(tokens).toEqual({ accessToken: 'ghu_access' });
  });

  it('throws on denial', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'access_denied' }));
    await expect(
      pollForToken('Iv1.test', code, fakeClock()),
    ).rejects.toMatchObject({ code: 'access_denied' });
  });

  it('throws when GitHub reports the code expired', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'expired_token' }));
    await expect(
      pollForToken('Iv1.test', code, fakeClock()),
    ).rejects.toMatchObject({ code: 'expired_token' });
  });

  it('stops polling once the code lifetime has passed', async () => {
    fetchMock.mockResolvedValue(json({ error: 'authorization_pending' }));
    const err = await pollForToken(
      'Iv1.test',
      { ...code, expiresIn: 12 },
      fakeClock(),
    ).catch((e) => e);

    expect(err).toBeInstanceOf(DeviceFlowError);
    expect(err.code).toBe('expired_token');
    // Polls at 5s and 10s; the 12s deadline ends it before a third poll.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('refreshAccessToken', () => {
  it('sends the refresh grant without a client secret and returns the rotated pair', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        access_token: 'ghu_new',
        expires_in: 28800,
        refresh_token: 'ghr_new',
        refresh_token_expires_in: 15897600,
      }),
    );

    const tokens = await refreshAccessToken('Iv1.test', 'ghr_old', () => 0);
    expect(formOf(fetchMock.mock.calls[0])).toEqual({
      client_id: 'Iv1.test',
      grant_type: 'refresh_token',
      refresh_token: 'ghr_old',
    });
    expect(tokens).toEqual({
      accessToken: 'ghu_new',
      expiresAt: 28800 * 1000,
      refreshToken: 'ghr_new',
      refreshTokenExpiresAt: 15897600 * 1000,
    });
  });

  it('throws on a rejected refresh token', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'bad_refresh_token' }));
    await expect(
      refreshAccessToken('Iv1.test', 'ghr_old'),
    ).rejects.toMatchObject({ code: 'bad_refresh_token' });
  });
});

describe('appAccess', () => {
  const install = (over: Record<string, unknown> = {}) => ({
    id: 7,
    account: { login: 'Acme' },
    repository_selection: 'selected',
    permissions: { pull_requests: 'write', contents: 'read' },
    ...over,
  });
  const urlOf = (i: number) => String(fetchMock.mock.calls[i][0]);

  it('is not_installed when no installation is on the owner', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ installations: [install({ account: { login: 'other' } })] }),
    );
    await expect(appAccess('ghu_x', 'acme', 'demo')).resolves.toBe(
      'not_installed',
    );
    expect(urlOf(0)).toContain('/user/installations?per_page=100&page=1');
  });

  it('is no_pr_permission when the App cannot write pull requests', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ installations: [install({ permissions: { contents: 'read' } })] }),
    );
    await expect(appAccess('ghu_x', 'acme', 'demo')).resolves.toBe(
      'no_pr_permission',
    );
  });

  it('checks the user can reach the repo even on an all-repos install', async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ installations: [install({ repository_selection: 'all' })] }),
      )
      .mockResolvedValueOnce(json({ repositories: [{ full_name: 'acme/x' }] }));
    await expect(appAccess('ghu_x', 'acme', 'demo')).resolves.toBe(
      'not_installed',
    );
    expect(urlOf(1)).toContain('/user/installations/7/repositories');
  });

  it('pages through selected repositories, matching case-insensitively', async () => {
    const page = (n: number, from: number) =>
      Array.from({ length: n }, (_, i) => ({ full_name: `acme/r${from + i}` }));
    fetchMock
      .mockResolvedValueOnce(json({ installations: [install()] }))
      .mockResolvedValueOnce(json({ repositories: page(100, 0) }))
      .mockResolvedValueOnce(
        json({ repositories: [...page(3, 100), { full_name: 'ACME/Demo' }] }),
      );
    await expect(appAccess('ghu_x', 'acme', 'demo')).resolves.toBe('ok');
    expect(urlOf(2)).toContain(
      '/user/installations/7/repositories?per_page=100&page=2',
    );
  });

  it('is not_installed when the repo is not among the selected ones', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ installations: [install()] }))
      .mockResolvedValueOnce(json({ repositories: [{ full_name: 'acme/x' }] }));
    await expect(appAccess('ghu_x', 'acme', 'demo')).resolves.toBe(
      'not_installed',
    );
  });
});
