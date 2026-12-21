import { error, redirect } from '@sveltejs/kit';
import {
  buildAuthorizeUrl,
  cookieOptions,
  createState,
  LOGIN_TTL_SECONDS,
  RETURN_COOKIE,
  resolveRedirectUri,
  STATE_COOKIE,
  safeRedirectPath,
} from '#lib/server/oauth.ts';
import { dev } from '$app/env';
import {
  GITHUB_APP_CLIENT_ID,
  GITHUB_OAUTH_CALLBACK_URLS,
} from '$app/env/private';

export const GET = ({ url, cookies }) => {
  // Before any cookie is set: an unknown origin gets nothing to carry over.
  const callback = resolveRedirectUri(GITHUB_OAUTH_CALLBACK_URLS, url.origin);
  if (!callback.ok) error(callback.status, callback.message);

  const state = createState();
  const options = { ...cookieOptions(!dev), maxAge: LOGIN_TTL_SECONDS };

  cookies.set(STATE_COOKIE, state, options);
  cookies.set(
    RETURN_COOKIE,
    safeRedirectPath(url.searchParams.get('redirectTo')),
    options,
  );

  redirect(
    302,
    buildAuthorizeUrl(GITHUB_APP_CLIENT_ID, state, callback.redirectUri),
    {
      external: ['https://github.com'],
    },
  );
};
