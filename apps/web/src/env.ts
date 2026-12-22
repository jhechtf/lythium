import { defineEnvVars } from '@sveltejs/kit/env';
import { building } from '$app/env';

/** A required, non-empty string. Not needed to build, only to run. */
const required = (name: string) => (value: string | undefined) => {
  if (!value && !building) throw new Error(`${name} must be set`);
  return value ?? '';
};

/** True only for an exact https origin: no path, query or trailing slash. */
const isHttpsOrigin = (value: string) =>
  URL.canParse(value) &&
  new URL(value).protocol === 'https:' &&
  new URL(value).origin === value;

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
  GITHUB_OAUTH_ORIGINS: {
    schema: (value: string | undefined) => {
      const invalid = (value ?? '')
        .split(',')
        .map((o) => o.trim())
        .filter((o) => o && !isHttpsOrigin(o));
      if (invalid.length && !building)
        throw new Error(
          `GITHUB_OAUTH_ORIGINS is invalid: expected comma-separated origins such as https://example.com, got ${invalid.join(', ')}`,
        );
      return value ?? '';
    },
    description:
      'Optional. Comma-separated exact origins this deployment serves. When set, sign-in sends `<origin>/auth/github/callback` as redirect_uri and refuses other origins; unset, GitHub uses the App default.',
  },
  API_URL: {
    schema: required('API_URL'),
    description: 'Base URL of the Lythium API (apps/api), no trailing slash.',
  },
});
