import { describe, expect, it, vi } from 'vitest';
import * as groups from './+server';
import * as one from './[group_id]/+server';
import * as generate from './generate/+server';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({ API_URL: 'http://api.test' }));

type Handler = (event: unknown) => Promise<Response>;

function call(
  handler: unknown,
  { method = 'GET', body, token = 'secret', groupId = '5' } = {} as {
    method?: string;
    body?: unknown;
    token?: string;
    groupId?: string;
  },
  fetch: typeof globalThis.fetch,
) {
  const cookies = { get: vi.fn(() => token), delete: vi.fn() };
  const request = new Request('http://web.test/x', {
    method,
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  const result = (handler as Handler)({
    params: { owner: 'acme', repo: 'web', number: '7', group_id: groupId },
    cookies,
    request,
    fetch,
    setHeaders: vi.fn(),
  });
  return { result, cookies };
}

const reply = (body: unknown, status = 200, headers?: HeadersInit) =>
  vi.fn(async () => Response.json(body, { status, headers }));

const PR = 'http://api.test/repos/github/acme/web/pr/7';

describe('guided group endpoints', () => {
  it.each([
    ['POST', groups.POST, '/groups', { name: 'API' }],
    ['PUT', groups.PUT, '/groups', { groups: [], source: 'ai' }],
    ['POST', generate.POST, '/groups/generate', { strategy: 'feature' }],
    ['PATCH', one.PATCH, '/groups/5', { addFiles: [{ path: 'a.ts' }] }],
  ])(
    '%s %s forwards the JSON body with the session token',
    async (method, handler, path, body) => {
      const fetch = reply({ ok: true }, 200);
      const res = await call(handler, { method, body }, fetch).result;
      expect(res.status).toBe(200);
      expect(fetch).toHaveBeenCalledWith(`${PR}${path}`, {
        method,
        headers: {
          Authorization: 'Bearer secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    },
  );

  it('still reads groups with GET', async () => {
    const fetch = reply({ headSha: 'h', groups: [] });
    const res = await call(groups.GET, {}, fetch).result;
    expect(await res.json()).toEqual({ headSha: 'h', groups: [] });
    expect(fetch).toHaveBeenCalledWith(`${PR}/groups`, expect.anything());
  });

  it('encodes the group id', async () => {
    const fetch = reply({});
    await call(
      one.PATCH,
      { method: 'PATCH', body: {}, groupId: '1/../2' },
      fetch,
    ).result;
    expect(fetch).toHaveBeenCalledWith(
      `${PR}/groups/1%2F..%2F2`,
      expect.anything(),
    );
  });

  it('refuses a signed-out write without calling the API', async () => {
    const fetch = reply({});
    const res = await call(
      groups.PUT,
      { method: 'PUT', body: { groups: [] }, token: '' },
      fetch,
    ).result;
    expect(res.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [
      403,
      'Only the PR author or someone with push access can change review groups',
    ],
    [409, 'The PR changed while loading; retry'],
    [503, 'Guided review is not configured'],
  ])('passes on a %i refusal from the API', async (status, error) => {
    const fetch = reply({ error }, status);
    const res = await call(
      groups.PUT,
      { method: 'PUT', body: { groups: [] } },
      fetch,
    ).result;
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
  });

  it('passes on a rate limit with its Retry-After', async () => {
    const fetch = reply({ error: 'Too many generations' }, 429, {
      'retry-after': '120',
    });
    const res = await call(
      generate.POST,
      { method: 'POST', body: { strategy: 'feature' } },
      fetch,
    ).result;
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('120');
  });

  it('ends the session when GitHub rejects the token', async () => {
    const { result, cookies } = call(
      one.PATCH,
      { method: 'PATCH', body: {} },
      reply({ error: 'bad' }, 401),
    );
    expect((await result).status).toBe(401);
    expect(cookies.delete).toHaveBeenCalled();
  });

  it('hides an unexpected API failure behind the route’s message', async () => {
    const res = await call(
      groups.POST,
      { method: 'POST', body: { name: 'x' } },
      reply({ error: 'stack trace' }, 500),
    ).result;
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: 'Could not create the review group',
    });
  });
});
