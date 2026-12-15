import { redirect } from '@sveltejs/kit';
import { clearSession, LOGIN_PATH } from '#lib/server/session.ts';
import { dev } from '$app/env';
import type { RequestHandler } from './$types';

/**
 * Signs out of Lythium by clearing the session cookie. The GitHub
 * authorization itself is left alone. POST only, so a link or prefetch can't
 * sign anyone out; SvelteKit's origin check covers cross-site form posts.
 */
export const POST: RequestHandler = ({ cookies, setHeaders }) => {
  clearSession(cookies, !dev);
  setHeaders({ 'cache-control': 'no-store' });
  redirect(303, LOGIN_PATH);
};
