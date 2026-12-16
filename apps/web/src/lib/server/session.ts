import { type Cookies, redirect } from '@sveltejs/kit';
import type { Viewer } from '#lib/viewer.ts';
import {
  COOKIE_PATH,
  cookieOptions,
  safeRedirectPath,
  TOKEN_COOKIE,
} from './oauth.ts';

export const LOGIN_PATH = '/login';
const USER_URL = 'https://api.github.com/user';

/**
 * A validated post-login destination. Besides `safeRedirectPath`, auth
 * routes themselves are refused so a return path can never cause a loop.
 */
export function returnTarget(value: string | null | undefined): string {
  const path = safeRedirectPath(value);
  const pathname = path.split(/[?#]/, 1)[0];
  if (
    pathname === LOGIN_PATH ||
    pathname.startsWith(`${LOGIN_PATH}/`) ||
    pathname === '/logout' ||
    pathname.startsWith('/auth/')
  ) {
    return '/';
  }
  return path;
}

/** The sign-in page, remembering `url` (path and query) as the return path. */
export function loginHref(url: URL, reason?: 'expired'): string {
  const params = new URLSearchParams();
  const back = returnTarget(url.pathname + url.search);
  if (back !== '/') params.set('redirectTo', back);
  if (reason) params.set('reason', reason);
  const qs = params.toString();
  return qs ? `${LOGIN_PATH}?${qs}` : LOGIN_PATH;
}

/** The session token, or a redirect to the sign-in page when there is none. */
export function requireToken(cookies: Cookies, url: URL): string {
  const token = cookies.get(TOKEN_COOKIE);
  if (!token) redirect(303, loginHref(url));
  return token;
}

/** Clears the session cookie (same path and flags it was set with). */
export function clearSession(cookies: Cookies, secure: boolean): void {
  cookies.delete(TOKEN_COOKIE, { ...cookieOptions(secure), path: COOKIE_PATH });
}

/**
 * Drops a session GitHub or the API no longer accepts and sends the user to
 * sign in again, returning to `url` afterwards. Clearing the cookie first
 * means the next visit cannot bounce straight back here.
 */
export function expireSession(
  cookies: Cookies,
  url: URL,
  secure: boolean,
): never {
  clearSession(cookies, secure);
  redirect(303, loginHref(url, 'expired'));
}

export type ViewerResult =
  | { ok: true; viewer: Viewer }
  /** GitHub rejected the token: the session is over. */
  | { ok: false; kind: 'expired' }
  /** GitHub could not answer (down, rate limited, refused): not a sign-out. */
  | { ok: false; kind: 'unavailable' };

/**
 * The signed-in GitHub account, reduced to what the app chrome shows. The
 * token is only sent to GitHub and never returned.
 */
export async function fetchViewer(
  token: string,
  fetch: typeof globalThis.fetch,
): Promise<ViewerResult> {
  try {
    const res = await fetch(USER_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        // GitHub answers 403 without one, and Workers (unlike Node) send none.
        'User-Agent': 'lythium-web',
      },
    });
    if (res.status === 401) return { ok: false, kind: 'expired' };
    if (!res.ok) return { ok: false, kind: 'unavailable' };
    const body = (await res.json()) as {
      login?: unknown;
      name?: unknown;
      avatar_url?: unknown;
    };
    if (typeof body.login !== 'string' || !body.login) {
      return { ok: false, kind: 'unavailable' };
    }
    const name =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : body.login;
    const avatarUrl =
      typeof body.avatar_url === 'string' &&
      body.avatar_url.startsWith('https://')
        ? body.avatar_url
        : null;
    return { ok: true, viewer: { name, login: body.login, avatarUrl } };
  } catch {
    return { ok: false, kind: 'unavailable' };
  }
}
