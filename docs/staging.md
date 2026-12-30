# Staging

Staging runs the web app, the API and the GitHub App webhook service on Cloudflare Workers. Its database is the Neon `staging` branch, reached through Hyperdrive.

| Worker | Reachable |
| --- | --- |
| `lythium-web-staging` | `staging.lythium.tools` and its `workers.dev` URL, behind the Cloudflare Access application "Lythium staging (web)" |
| `lythium-api-staging` | Only from the web Worker, through a service binding |
| `lythium-github-app-staging` | `workers.dev` URL, public so GitHub can deliver webhooks |

## Automatic deploys

`.github/workflows/migrate.yml` runs after every CI run on `main` that passes. It:

1. migrates `e2e`
2. migrates `staging`
3. then runs two independent jobs:
   - deploys staging: the API, then the webhook service, then the web app
   - migrates `production`, after approval

If a job fails, the jobs that depend on it don't run. A failed staging migration stops both the staging deploy and the production migration. A failed staging deploy doesn't stop the production migration, and production can migrate before the staging deploy finishes.

Each database and the staging deploy has its own queue. A production migration waiting for approval doesn't hold up `e2e` or staging. A run in progress is never cancelled. If several runs are waiting in one queue, only the newest one runs. A run can still start after a newer one has finished, so the deploy first checks that its commit is still the head of `main` and skips itself if not. That check narrows the race without closing it.

## GitHub setup

The `staging` environment in the repository settings needs:

| Name | Kind | Value |
| --- | --- | --- |
| `DB_URL` | Secret | Direct (unpooled) connection string for the Neon `staging` branch |
| `CLOUDFLARE_API_TOKEN` | Secret | Account API token with the Workers **Editor** role, scoped to the three staging Workers only |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Cloudflare account ID |

`Editor` replaces the legacy "Workers Scripts › Edit" permission. It can deploy existing Workers but not create them, so if a staging Worker is ever recreated, give the token product-level `Admin` for that first deploy. Bindings such as Hyperdrive need no extra permission.

## Sign-in callback URLs

The web Worker serves `https://staging.lythium.tools` and `https://lythium-web-staging.jhechtf.workers.dev`. Both are listed in `GITHUB_OAUTH_ORIGINS` in `apps/web/wrangler.jsonc`. Sign-in sends `<origin>/auth/github/callback` for the origin the request arrived on as `redirect_uri`, both when redirecting to GitHub and when exchanging the code, so GitHub returns the user to the origin that holds the sign-in cookies. Sign-in on any other origin is refused.

The staging GitHub App must list both callback URLs, or GitHub rejects the authorize request with a `redirect_uri` mismatch:

- `https://staging.lythium.tools/auth/github/callback`
- `https://lythium-web-staging.jhechtf.workers.dev/auth/github/callback`

To add or remove an origin, change the App's Callback URLs and `GITHUB_OAUTH_ORIGINS` together, and cover the origin in the Cloudflare Access application. Leave the variable unset in other environments to keep GitHub's default callback URL.

## Worker secrets

Worker secrets are stored in Cloudflare, not in GitHub. They must exist before the first deploy, and deploys keep them. To set one, run this from the app's directory:

```
pnpm exec wrangler secret put <NAME> --env staging
```

| Worker | Secrets |
| --- | --- |
| `lythium-web-staging` | `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` |
| `lythium-github-app-staging` | `GITHUB_APP_ID`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_APP_PRIVATE_KEY` (PKCS#8 PEM contents, see `apps/github-app/wrangler.jsonc`) |
| `lythium-api-staging` | `ANTHROPIC_API_KEY` (AI clustering; without it, grouping falls back to directories) |

## Deploying by hand

Sign in with `pnpm --filter @lythium/api exec wrangler login`, then run:

```
DB_URL=… pnpm --filter @lythium/db migrate
pnpm --filter @lythium/api deploy:staging
pnpm --filter @lythium/github-app deploy:staging
pnpm --filter web deploy:staging
```
