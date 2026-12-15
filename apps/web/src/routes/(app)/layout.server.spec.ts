import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { load } from './+layout.server';

vi.mock('$app/env', () => ({ dev: false }));

const run = (path: string, fetch: typeof globalThis.fetch, token?: string) => {
  const cookies = { get: vi.fn(() => token), delete: vi.fn() };
  const setHeaders = vi.fn();
  // biome-ignore lint/suspicious/noExplicitAny: partial load event
  const result = (load as any)({
    url: new URL(`http://web.test${path}`),
    cookies,
    fetch,
    setHeaders,
    untrack: <T>(fn: () => T) => fn(),
  }).catch((e: unknown) => e);
  return { result, cookies, setHeaders };
};

const reply = (status: number, body: unknown = {}) =>
  vi.fn(async () => Response.json(body, { status }));

describe('signed-in layout load', () => {
  it('redirects signed-out visits to sign in without calling GitHub', async () => {
    const fetch = reply(200);
    const { result, setHeaders } = run('/pr/a/b/1?file=x', fetch);
    const err = await result;
    expect(isRedirect(err)).toBe(true);
    expect(err.location).toBe(
      `/login?redirectTo=${encodeURIComponent('/pr/a/b/1?file=x')}`,
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(setHeaders).toHaveBeenCalledWith({
      'cache-control': 'private, no-store',
    });
  });

  it('returns the account for the header and never the token', async () => {
    const fetch = reply(200, {
      login: 'octocat',
      name: null,
      avatar_url: 'https://avatars.githubusercontent.com/u/1',
    });
    const data = await run('/', fetch, 'gho_secret').result;
    expect(data).toEqual({
      viewer: {
        name: 'octocat',
        login: 'octocat',
        avatarUrl: 'https://avatars.githubusercontent.com/u/1',
      },
    });
    expect(JSON.stringify(data)).not.toContain('gho_secret');
  });

  it('clears an expired session and returns to the page after sign in', async () => {
    const { result, cookies } = run('/?status=open', reply(401), 'old');
    const err = await result;
    expect(isRedirect(err)).toBe(true);
    expect(err.location).toBe(
      `/login?redirectTo=${encodeURIComponent('/?status=open')}&reason=expired`,
    );
    expect(cookies.delete).toHaveBeenCalledWith(
      'token',
      expect.objectContaining({ path: '/' }),
    );
  });

  it('keeps the session when GitHub is unavailable', async () => {
    const { result, cookies } = run('/', reply(503), 't');
    expect(await result).toEqual({ viewer: null });
    expect(cookies.delete).not.toHaveBeenCalled();
  });
});
