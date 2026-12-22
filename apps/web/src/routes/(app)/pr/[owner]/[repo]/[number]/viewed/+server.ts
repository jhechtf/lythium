import { error } from '@sveltejs/kit';
import { TOKEN_COOKIE } from '#lib/server/oauth.ts';
import { clearSession } from '#lib/server/session.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/**
 * Saves one Viewed mark for the signed-in reviewer: `{ path, viewed }`,
 * forwarded to the API's `PUT /files/viewed` with the session token, which
 * never reaches the browser. Answers 204 only once the API saved it.
 */
export const PUT: RequestHandler = async ({
  params,
  cookies,
  request,
  fetch,
  setHeaders,
}) => {
  setHeaders({ 'cache-control': 'no-store' });
  const token = cookies.get(TOKEN_COOKIE);
  if (!token) error(401, 'Sign in to mark files as viewed');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    error(400, 'Expected a JSON body');
  }
  const { path, viewed } = (body ?? {}) as { path?: unknown; viewed?: unknown };
  if (typeof path !== 'string' || !path || typeof viewed !== 'boolean') {
    error(400, 'Expected a file path and whether it is viewed');
  }

  const { owner, repo, number } = params;
  const url = `${API_URL}/repos/github/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pr/${encodeURIComponent(number)}/files/viewed`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ paths: [path], viewed }),
    });
  } catch {
    error(502, 'Could not save the viewed mark');
  }

  if (!res.ok) {
    // As on the page: the API answers 401 only when GitHub rejects the token.
    if (res.status === 401) {
      clearSession(cookies, !dev);
      error(401, 'Your session expired');
    }
    if (res.status === 403 || res.status === 404 || res.status === 429) {
      error(res.status, 'Could not save the viewed mark');
    }
    error(502, 'Could not save the viewed mark');
  }
  return new Response(null, { status: 204 });
};
