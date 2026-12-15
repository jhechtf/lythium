import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import {
  clearSession,
  expireSession,
  fetchViewer,
  loginHref,
  requireToken,
  returnTarget,
} from './session';

const cookies = (token?: string) =>
  // biome-ignore lint/suspicious/noExplicitAny: partial Cookies
  ({ get: vi.fn(() => token), delete: vi.fn() }) as any;

const caught = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { status: number; location: string };
  }
  throw new Error('expected a throw');
};

describe('returnTarget', () => {
  it.each([
    ['/pr/a/b/1?file=x#L2', '/pr/a/b/1?file=x#L2'],
    ['/?status=open&page=2', '/?status=open&page=2'],
    ['https://evil.com', '/'],
    ['//evil.com', '/'],
    ['/login', '/'],
    ['/login?redirectTo=/x', '/'],
    ['/logout', '/'],
    ['/auth/github/login?redirectTo=/', '/'],
    ['/loginx', '/loginx'],
    [null, '/'],
  ])('%s -> %s', (input, expected) => {
    expect(returnTarget(input)).toBe(expected);
  });
});

describe('loginHref', () => {
  it('keeps the path and query as the return path', () => {
    expect(loginHref(new URL('http://web.test/pr/a/b/1?file=x'))).toBe(
      `/login?redirectTo=${encodeURIComponent('/pr/a/b/1?file=x')}`,
    );
  });

  it('omits the default return path and adds a reason', () => {
    expect(loginHref(new URL('http://web.test/'))).toBe('/login');
    expect(loginHref(new URL('http://web.test/'), 'expired')).toBe(
      '/login?reason=expired',
    );
  });
});

describe('requireToken', () => {
  it('returns the token cookie', () => {
    const c = cookies('tok');
    expect(requireToken(c, new URL('http://web.test/'))).toBe('tok');
    expect(c.get).toHaveBeenCalledWith('token');
  });

  it('redirects to sign in when signed out', () => {
    const err = caught(() =>
      requireToken(cookies(), new URL('http://web.test/?q=a%20b')),
    );
    expect(isRedirect(err)).toBe(true);
    expect(err.location).toBe(
      `/login?redirectTo=${encodeURIComponent('/?q=a%20b')}`,
    );
  });
});

describe('clearing the session', () => {
  it('deletes the token cookie on the path it was set with', () => {
    const c = cookies('tok');
    clearSession(c, true);
    expect(c.delete).toHaveBeenCalledWith('token', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
    });
  });

  it('expiring clears the cookie, then redirects with the reason', () => {
    const c = cookies('tok');
    const err = caught(() =>
      expireSession(c, new URL('http://web.test/pr/a/b/1'), false),
    );
    expect(c.delete).toHaveBeenCalledWith(
      'token',
      expect.objectContaining({ path: '/' }),
    );
    expect(err.location).toBe(
      `/login?redirectTo=${encodeURIComponent('/pr/a/b/1')}&reason=expired`,
    );
  });
});

describe('fetchViewer', () => {
  const reply = (status: number, body: unknown = {}) =>
    vi.fn(async () => Response.json(body, { status }));

  it('returns only the name, login and avatar', async () => {
    const fetch = reply(200, {
      login: 'octocat',
      name: 'The Octocat',
      avatar_url: 'https://avatars.githubusercontent.com/u/1',
      email: 'o@example.com',
      id: 1,
    });
    const r = await fetchViewer('gho_tok', fetch);
    expect(r).toEqual({
      ok: true,
      viewer: {
        name: 'The Octocat',
        login: 'octocat',
        avatarUrl: 'https://avatars.githubusercontent.com/u/1',
      },
    });
    expect(JSON.stringify(r)).not.toContain('gho_tok');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/user');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer gho_tok',
    );
    expect((init.headers as Record<string, string>)['User-Agent']).toBe(
      'lythium-web',
    );
  });

  it.each([null, '', '   '])(
    'falls back to the login for name %j',
    async (name) => {
      const r = await fetchViewer(
        't',
        reply(200, { login: 'octocat', name, avatar_url: null }),
      );
      expect(r).toEqual({
        ok: true,
        viewer: { name: 'octocat', login: 'octocat', avatarUrl: null },
      });
    },
  );

  it('treats a 401 as an expired session', async () => {
    expect(await fetchViewer('t', reply(401))).toEqual({
      ok: false,
      kind: 'expired',
    });
  });

  it.each([403, 429, 500, 502])(
    'treats a %i as GitHub being unavailable, not a sign-out',
    async (status) => {
      expect(await fetchViewer('t', reply(status))).toEqual({
        ok: false,
        kind: 'unavailable',
      });
    },
  );

  it('handles a network failure or an unexpected body', async () => {
    const down = vi.fn().mockRejectedValue(new Error('down'));
    expect(await fetchViewer('t', down)).toMatchObject({ kind: 'unavailable' });
    expect(await fetchViewer('t', reply(200, {}))).toMatchObject({
      kind: 'unavailable',
    });
  });
});
