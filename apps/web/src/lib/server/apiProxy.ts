import { json, type RequestEvent } from '@sveltejs/kit';
import { TOKEN_COOKIE } from './oauth.ts';
import { clearSession } from './session.ts';

type PRParams = { owner: string; repo: string; number: string };

export type ForwardOptions = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** API path under the PR, e.g. `/groups`. Segments must already be encoded. */
  path: string;
  /** Shown when the API can't be reached or fails, e.g. `Could not load the review groups`. */
  failure: string;
  apiUrl: string;
  secure: boolean;
};

/** Statuses whose API answer is passed on (with its `error` and `code`). */
const PASS_THROUGH = new Set([400, 403, 404, 409, 413, 422, 429, 503]);

function encode(value: string) {
  return encodeURIComponent(value);
}

/**
 * Forwards one guided-review request to the API with the session token,
 * which never reaches the browser. Writes with a body must be JSON (so a
 * cross-site form can't send one); a DELETE has no body, and a cross-site page
 * can't send one without CORS. The API's own answer comes back for success and for the
 * errors a client handles (`stale_head`, `own_pr`, …); anything else is a 502
 * with `failure`. A 401 means GitHub refused the token: the session is over.
 */
export async function forwardToApi(
  event: Pick<RequestEvent, 'cookies' | 'request' | 'fetch' | 'setHeaders'> & {
    params: PRParams;
  },
  options: ForwardOptions,
): Promise<Response> {
  const { cookies, request, fetch, setHeaders, params } = event;
  setHeaders({ 'cache-control': 'no-store' });

  const token = cookies.get(TOKEN_COOKIE);
  if (!token) return json({ error: 'Sign in to continue' }, { status: 401 });

  let body: string | undefined;
  if (options.method !== 'GET' && options.method !== 'DELETE') {
    const type = request.headers.get('content-type') ?? '';
    if (!/^application\/json\b/i.test(type)) {
      return json({ error: 'Expected a JSON body' }, { status: 415 });
    }
    try {
      body = JSON.stringify(await request.json());
    } catch {
      return json({ error: 'Expected a JSON body' }, { status: 400 });
    }
  }

  const url = `${options.apiUrl}/repos/github/${encode(params.owner)}/${encode(params.repo)}/pr/${encode(params.number)}${options.path}`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body,
    });
  } catch {
    return json({ error: options.failure }, { status: 502 });
  }

  if (res.status === 401) {
    clearSession(cookies, options.secure);
    return json(
      { error: 'Your session expired. Sign in again.' },
      { status: 401 },
    );
  }
  if (res.status === 204) return new Response(null, { status: 204 });

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    return json({ error: options.failure }, { status: 502 });
  }

  if (res.ok) return json(payload, { status: res.status });
  if (!PASS_THROUGH.has(res.status)) {
    return json({ error: options.failure }, { status: 502 });
  }
  // Only the fields clients use; nothing else from upstream is echoed.
  const info = (payload ?? {}) as Record<string, unknown>;
  const out: Record<string, string> = {
    error:
      typeof info.error === 'string' && info.error
        ? info.error
        : options.failure,
  };
  for (const key of ['code', 'headSha', 'pendingCommitId']) {
    if (typeof info[key] === 'string') out[key] = info[key] as string;
  }
  const headers: Record<string, string> = {};
  const retry = res.headers.get('retry-after');
  if (retry) headers['retry-after'] = retry;
  return json(out, { status: res.status, headers });
}
