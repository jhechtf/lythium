import { defineEnvVars } from '@sveltejs/kit/env';
import { building } from '$app/env';
import { parseCallbackUrls } from '#lib/server/oauth.ts';

/** A required, non-empty string. Not needed to build, only to run. */
const required = (name: string) => (value: string | undefined) => {
  if (!value && !building) throw new Error(`${name} must be set`);
  return value ?? '';
};

// Read when the server starts, not inlined at build time, so each deployment
// supplies its own (Wrangler vars and secrets on Cloudflare, `.env` locally) and
// secrets never end up in the build output. They are server-only: import them
// from `$app/env/private`.
export const variables = defineEnvVars({
  GITHUB_APP_CLIENT_ID: {
    schema: required('GITHUB_APP_CLIENT_ID'),
    description: 'Client ID of the Lythium GitHub App (OAuth login).',
  },
  GITHUB_APP_CLIENT_SECRET: {
    schema: required('GITHUB_APP_CLIENT_SECRET'),
    description: 'Client secret of the Lythium GitHub App.',
  },
  GITHUB_OAUTH_CALLBACK_URLS: {
    schema: (value: string | undefined) => {
      if (value?.trim() && !building && !parseCallbackUrls(value))
        throw new Error(
          'GITHUB_OAUTH_CALLBACK_URLS is invalid: expected comma-separated `https://<host>/auth/github/callback` URLs, one per origin, with no trailing slash',
        );
      return value ?? '';
    },
    description:
      'Optional. Comma-separated GitHub callback URLs, one per origin this deployment serves (each `<origin>/auth/github/callback`, registered on the App). When set, sign-in sends the matching one as redirect_uri and refuses other origins; when empty, GitHub uses the App default.',
  },
  API_URL: {
    schema: required('API_URL'),
    description: 'Base URL of the Lythium API (apps/api), no trailing slash.',
  },
});
