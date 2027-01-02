import { describe, expect, it, vi } from 'vitest';
import { DELETE, PATCH } from './+server';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({ API_URL: 'http://api.test' }));

type Handler = (event: unknown) => Promise<Response>;

function call(
  handler: unknown,
  request: Request,
  fetch: typeof globalThis.fetch,
  commentId = 'PRRC_1',
) {
  return (handler as Handler)({
    params: { owner: 'acme', repo: 'web', number: '7', comment_id: commentId },
    cookies: { get: vi.fn(() => 'secret'), delete: vi.fn() },
    request,
    fetch,
    setHeaders: vi.fn(),
  });
}

const COMMENT = 'http://api.test/repos/github/acme/web/pr/7/review-comments';

describe('one review comment', () => {
  it('forwards an edit as JSON', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ comment: { id: 'PRRC_1' } }),
    );
    const res = await call(
      PATCH,
      new Request('http://web.test/x', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: 'Edited' }),
      }),
      fetch,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ comment: { id: 'PRRC_1' } });
    expect(fetch).toHaveBeenCalledWith(`${COMMENT}/PRRC_1`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer secret',
        'Content-Type': 'application/json',
      },
      body: '{"body":"Edited"}',
    });
  });

  it('forwards a delete with no body and answers 204', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    const res = await call(
      DELETE,
      new Request('http://web.test/x', { method: 'DELETE' }),
      fetch,
      'PRRC_1/../x',
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(fetch).toHaveBeenCalledWith(`${COMMENT}/PRRC_1%2F..%2Fx`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer secret' },
      body: undefined,
    });
  });

  it('passes on why a delete was refused', async () => {
    const fetch = vi.fn(async () =>
      Response.json(
        { error: 'You can only change your own comments', code: 'not_author' },
        { status: 403 },
      ),
    );
    const res = await call(
      DELETE,
      new Request('http://web.test/x', { method: 'DELETE' }),
      fetch,
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: 'You can only change your own comments',
      code: 'not_author',
    });
  });
});
