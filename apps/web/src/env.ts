import { defineEnvVars } from '@sveltejs/kit/env';
import { building } from '$app/env';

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
  API_URL: {
    schema: required('API_URL'),
    description: 'Base URL of the Lythium API (apps/api), no trailing slash.',
  },
});
