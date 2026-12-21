import { error, redirect } from '@sveltejs/kit';
import {
  COOKIE_PATH,
  completeLogin,
  cookieOptions,
  RETURN_COOKIE,
  resolveRedirectUri,
  STATE_COOKIE,
  safeRedirectPath,
  TOKEN_COOKIE,
} from '#lib/server/oauth.ts';
import { dev } from '$app/env';
import {
  GITHUB_APP_CLIENT_ID,
  GITHUB_APP_CLIENT_SECRET,
  GITHUB_OAUTH_CALLBACK_URLS,
} from '$app/env/private';

export const GET = async ({ url, cookies, fetch }) => {
  const stateCookie = cookies.get(STATE_COOKIE);
  const returnTo = safeRedirectPath(cookies.get(RETURN_COOKIE));

  // State and return cookies are single-use.
  cookies.delete(STATE_COOKIE, { path: COOKIE_PATH });
  cookies.delete(RETURN_COOKIE, { path: COOKIE_PATH });

  // The exchange must repeat the authorize request's redirect_uri.
  const callback = resolveRedirectUri(GITHUB_OAUTH_CALLBACK_URLS, url.origin);
  if (!callback.ok) error(callback.status, callback.message);

  const result = await completeLogin({
    params: url.searchParams,
    stateCookie,
    clientId: GITHUB_APP_CLIENT_ID,
    clientSecret: GITHUB_APP_CLIENT_SECRET,
    redirectUri: callback.redirectUri,
    fetch,
  });

  if (!result.ok) error(result.status, result.message);

  cookies.set(TOKEN_COOKIE, result.token, {
    ...cookieOptions(!dev),
    ...(result.expiresIn ? { maxAge: result.expiresIn } : {}),
  });

  redirect(303, returnTo);
};
