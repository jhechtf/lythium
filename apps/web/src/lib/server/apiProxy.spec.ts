import { describe, expect, it, vi } from 'vitest';
import { forwardToApi } from './apiProxy.ts';

const options = {
  method: 'GET' as const,
  path: '/groups',
  failure: 'Could not load the review groups',
  apiUrl: 'http://api.test',
  secure: true,
};

function event(
  fetch: typeof globalThis.fetch,
  { token = 'tok', request = new Request('http://web.test') } = {},
) {
  return {
    cookies: { get: vi.fn(() => token), delete: vi.fn() },
    request,
    fetch,
    setHeaders: vi.fn(),
    params: { owner: 'acme', repo: 'web', number: '7' },
  } as unknown as Parameters<typeof forwardToApi>[0];
}

const reply = (body: unknown, status = 200, headers?: HeadersInit) =>
  vi.fn(async () =>
    body === null
      ? new Response(null, { status })
      : Response.json(body, { status, headers }),
  );

const jsonPost = (body: unknown, type = 'application/json') =>
  new Request('http://web.test', {
    method: 'POST',
    headers: { 'content-type': type },
    body: JSON.stringify(body),
  });

describe('forwardToApi', () => {
  it('refuses without a session, before any API call', async () => {
    const fetch = reply({});
    const res = await forwardToApi(event(fetch, { token: '' }), options);
    expect(res.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('forwards to the PR path with the token and returns the answer', async () => {
    const fetch = reply({ headSha: 'abc', groups: [] });
    const e = event(fetch);
    const res = await forwardToApi(e, options);
    expect(await res.json()).toEqual({ headSha: 'abc', groups: [] });
    expect(fetch).toHaveBeenCalledWith(
      'http://api.test/repos/github/acme/web/pr/7/groups',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer tok' },
      }),
    );
    expect(e.setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-store' });
  });

  it('only forwards JSON writes', async () => {
    const fetch = reply(null, 204);
    const post = { ...options, method: 'POST' as const, path: '/reviews' };
    const form = await forwardToApi(
      event(fetch, { request: jsonPost({}, 'text/plain') }),
      post,
    );
    expect(form.status).toBe(415);
    expect(fetch).not.toHaveBeenCalled();

    const ok = await forwardToApi(
      event(fetch, { request: jsonPost({ event: 'COMMENT' }) }),
      post,
    );
    expect(ok.status).toBe(204);
    expect(fetch).toHaveBeenCalledWith(
      'http://api.test/repos/github/acme/web/pr/7/reviews',
      expect.objectContaining({
        method: 'POST',
        body: '{"event":"COMMENT"}',
      }),
    );
  });

  it('forwards a DELETE without a body and passes on its 204', async () => {
    const fetch = reply(null, 204);
    const del = {
      ...options,
      method: 'DELETE' as const,
      path: '/review-comments/PRRC_1',
    };
    // No content type and no body: a DELETE isn't refused for either.
    const request = new Request('http://web.test', { method: 'DELETE' });
    const res = await forwardToApi(event(fetch, { request }), del);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(fetch).toHaveBeenCalledWith(
      'http://api.test/repos/github/acme/web/pr/7/review-comments/PRRC_1',
      {
        method: 'DELETE',
        headers: { Authorization: 'Bearer tok' },
        body: undefined,
      },
    );
  });

  it('still only forwards JSON bodies for PATCH', async () => {
    const fetch = reply({ comment: {} });
    const patch = {
      ...options,
      method: 'PATCH' as const,
      path: '/review-comments/PRRC_1',
    };
    const form = await forwardToApi(
      event(fetch, {
        request: new Request('http://web.test', {
          method: 'PATCH',
          headers: { 'content-type': 'text/plain' },
          body: 'body=x',
        }),
      }),
      patch,
    );
    expect(form.status).toBe(415);
    const empty = await forwardToApi(
      event(fetch, {
        request: new Request('http://web.test', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
        }),
      }),
      patch,
    );
    expect(empty.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('passes on the error codes clients handle, and nothing else', async () => {
    const fetch = reply(
      { error: 'Moved on', code: 'stale_head', headSha: 'def', secret: 'x' },
      409,
    );
    const res = await forwardToApi(event(fetch), options);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Moved on',
      code: 'stale_head',
      headSha: 'def',
    });
  });

  it('turns other failures into a 502', async () => {
    const res = await forwardToApi(
      event(reply({ error: 'boom' }, 500)),
      options,
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: options.failure });

    const down = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const offline = await forwardToApi(event(down), options);
    expect(offline.status).toBe(502);
  });

  it('ends the session when GitHub refuses the token', async () => {
    const e = event(reply({ error: 'Bad credentials' }, 401));
    const res = await forwardToApi(e, options);
    expect(res.status).toBe(401);
    expect(e.cookies.delete).toHaveBeenCalled();
  });
});
