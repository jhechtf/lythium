import {
  expireSession,
  fetchViewer,
  requireToken,
} from '#lib/server/session.ts';
import { dev } from '$app/env';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({
  cookies,
  url,
  fetch,
  setHeaders,
  untrack,
}) => {
  // Signed-in pages must not be replayed from the HTTP cache after logout.
  setHeaders({ 'cache-control': 'private, no-store' });

  // Only the first visit needs the URL (for the return path); don't re-run
  // this load, and re-fetch the account, on every client-side navigation.
  const here = untrack(() => new URL(url));
  const token = requireToken(cookies, here);

  const result = await fetchViewer(token, fetch);
  if (!result.ok && result.kind === 'expired') {
    expireSession(cookies, here, !dev);
  }
  // GitHub being unavailable is not a sign-out: the page's own load reports
  // the problem, and the header falls back to a generic account.
  return { viewer: result.ok ? result.viewer : null };
};
