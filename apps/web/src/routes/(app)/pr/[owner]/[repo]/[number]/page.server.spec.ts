import { isHttpError, isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { load } from './+page.server';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({ API_URL: 'http://api.test' }));

const params = { owner: 'acme', repo: 'web', number: '7' };

const run = (
  search: string,
  fetch: typeof globalThis.fetch,
  token?: string,
) => {
  const cookies = { get: vi.fn(() => token), delete: vi.fn() };
  // biome-ignore lint/suspicious/noExplicitAny: partial load event
  const result = (load as any)({
    params,
    url: new URL(`http://web.test/pr/acme/web/7${search}`),
    cookies,
    fetch,
  }).catch((e: unknown) => e);
  return { result, cookies };
};

const reply = (status: number, body: unknown = {}) =>
  vi.fn(async () => Response.json(body, { status }));

describe('review load', () => {
  it('redirects signed-out visits to sign in, keeping the query, before any fetch', async () => {
    const fetch = reply(200);
    const err = await run('?file=src%2Fa.ts', fetch).result;
    expect(isRedirect(err)).toBe(true);
    expect(err.location).toBe(
      `/login?redirectTo=${encodeURIComponent('/pr/acme/web/7?file=src%2Fa.ts')}`,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('loads the stack with the bearer token', async () => {
    const fetch = reply(200, { stack: [] });
    const data = await run('', fetch, 'secret').result;
    const calls = fetch.mock.calls as unknown as [string, RequestInit][];
    const [, init] = calls.find(([url]) => url.endsWith('/diff')) ?? [];
    expect(init?.headers).toEqual({ Authorization: 'Bearer secret' });
    expect(data).toMatchObject({
      owner: 'acme',
      repo: 'web',
      number: 7,
      stack: [],
    });
  });

  it('streams the side panel without letting it fail the page', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/diff')) return Response.json({ stack: [] });
      if (url.endsWith('/checks')) throw new Error('down');
      return Response.json({ title: 'Refactor' });
    });
    const data = await run('', fetch as typeof globalThis.fetch, 't').result;
    await expect(data.details).resolves.toEqual({ title: 'Refactor' });
    await expect(data.checks).resolves.toBeNull();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'http://api.test/repos/github/acme/web/pr/7',
      'http://api.test/repos/github/acme/web/pr/7/checks',
      'http://api.test/repos/github/acme/web/pr/7/diff',
    ]);
  });

  it('clears an expired session and sends the user to sign in', async () => {
    const { result, cookies } = run('', reply(401), 'old');
    const err = await result;
    expect(isRedirect(err)).toBe(true);
    expect(err.location).toBe(
      `/login?redirectTo=${encodeURIComponent('/pr/acme/web/7')}&reason=expired`,
    );
    expect(cookies.delete).toHaveBeenCalled();
  });

  it.each([
    [403, 403],
    [404, 404],
    [429, 429],
    [500, 502],
  ])('maps API %i to a %i error without signing out', async (status, code) => {
    const { result, cookies } = run('', reply(status, { error: 'nope' }), 't');
    const err = await result;
    expect(isHttpError(err)).toBe(true);
    expect(err.status).toBe(code);
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('gives every API 404 the same error, whatever the body says', async () => {
    const bodies = [
      { error: 'PR not found' },
      { error: 'Not Found' },
      { error: 'Repository acme/web is private' },
      {},
    ];
    const errs = await Promise.all(
      bodies.map((body) => run('', reply(404, body), 't').result),
    );
    for (const err of errs) {
      expect(isHttpError(err)).toBe(true);
      expect(err.status).toBe(404);
      expect(err.body.message).toBe('Pull request not found');
    }
  });

  it('maps a network failure to a 502', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('down'));
    const err = await run('', fetch, 't').result;
    expect(err.status).toBe(502);
  });
});
