import type { InboxResponse } from '@lythium/api/types';
import {
  type InboxFailure,
  inboxApiParams,
  parseInboxQuery,
} from '#lib/inbox.ts';
import { expireSession, requireToken } from '#lib/server/session.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { PageServerLoad } from './$types';

function retryAfterSeconds(header: string | null): number | null {
  const seconds = Number.parseInt(header ?? '', 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

async function apiMessage(res: Response): Promise<string | null> {
  const body = await res.json().catch(() => null);
  return typeof body?.error === 'string' ? body.error : null;
}

export const load: PageServerLoad = async ({
  url,
  cookies,
  fetch,
  isDataRequest,
}) => {
  // Before anything else: a signed-out visit never reaches the API.
  const token = requireToken(cookies, url);
  const query = parseInboxQuery(url.searchParams);

  const fail = (failure: InboxFailure) => ({
    query,
    inbox: null,
    failure,
  });

  let res: Response;
  try {
    // A full page load (opening the inbox, reloading it, Retry) re-reads
    // GitHub, so a PR opened or closed moments ago shows up. In-app navigation
    // (filters, search, pages) may use the API's short cache.
    const params = inboxApiParams(query, { refresh: !isDataRequest });
    res = await fetch(`${API_URL}/inbox?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    return fail({
      kind: 'unavailable',
      message: 'The review inbox could not be reached.',
    });
  }

  if (res.ok) {
    const inbox: InboxResponse = await res.json();
    return { query, inbox, failure: null };
  }

  // The API answers 401 only when GitHub rejects the token itself.
  if (res.status === 401) expireSession(cookies, url, !dev);
  if (res.status === 403) {
    return fail({
      kind: 'auth',
      message:
        'GitHub denied access to your review requests. Check the app can access your organizations, then sign in again.',
    });
  }
  if (res.status === 400) {
    return fail({
      kind: 'invalid',
      message: (await apiMessage(res)) ?? 'That search is not supported.',
    });
  }
  if (res.status === 429) {
    return fail({
      kind: 'rate_limit',
      message: 'GitHub is rate limiting requests.',
      retryAfter: retryAfterSeconds(res.headers.get('retry-after')),
    });
  }
  return fail({
    kind: 'unavailable',
    message:
      res.status === 504
        ? 'GitHub took too long to respond.'
        : 'The review inbox is unavailable right now.',
  });
};
