import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { PUT } from './+server';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({ API_URL: 'http://api.test' }));

const run = (body: unknown, fetch: typeof globalThis.fetch, token?: string) => {
  const cookies = { get: vi.fn(() => token), delete: vi.fn() };
  const request = new Request('http://web.test/pr/acme/web/7/viewed', {
    method: 'PUT',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  // biome-ignore lint/suspicious/noExplicitAny: partial request event
  const result = (PUT as any)({
    params: { owner: 'acme', repo: 'web', number: '7' },
    cookies,
    request,
    fetch,
    setHeaders: vi.fn(),
  }).catch((e: unknown) => e);
  return { result, cookies };
};

const reply = (status: number) =>
  vi.fn(async () => new Response(null, { status }));

describe('PUT viewed', () => {
  it('forwards one mark to the API with the session token', async () => {
    const fetch = reply(204);
    const res = await run({ path: 'src/a.ts', viewed: true }, fetch, 'secret')
      .result;
    expect(res.status).toBe(204);
    expect(fetch).toHaveBeenCalledWith(
      'http://api.test/repos/github/acme/web/pr/7/files/viewed',
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ paths: ['src/a.ts'], viewed: true }),
      },
    );
  });

  it('refuses signed-out requests without calling the API', async () => {
    const fetch = reply(204);
    const err = await run({ path: 'a.ts', viewed: true }, fetch).result;
    expect(isHttpError(err)).toBe(true);
    expect(err.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['not JSON', 'nope'],
    ['missing path', { viewed: true }],
    ['non-boolean viewed', { path: 'a.ts', viewed: 'yes' }],
  ])('rejects a body that is %s', async (_, body) => {
    const fetch = reply(204);
    const err = await run(body, fetch, 't').result;
    expect(err.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('clears the session when the API rejects the token', async () => {
    const { result, cookies } = run(
      { path: 'a.ts', viewed: true },
      reply(401),
      't',
    );
    const err = await result;
    expect(err.status).toBe(401);
    expect(cookies.delete).toHaveBeenCalled();
  });

  it.each([
    [403, 403],
    [404, 404],
    [500, 502],
    [503, 502],
  ])('maps API %i to %i, never a success', async (status, code) => {
    const { result, cookies } = run(
      { path: 'a.ts', viewed: false },
      reply(status),
      't',
    );
    const err = await result;
    expect(isHttpError(err)).toBe(true);
    expect(err.status).toBe(code);
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('maps a network failure to a 502', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('down'));
    const err = await run({ path: 'a.ts', viewed: true }, fetch, 't').result;
    expect(err.status).toBe(502);
  });
});
