# Staging

Staging runs the web app, the API and the GitHub App webhook service on Cloudflare Workers. Its database is the Neon `staging` branch, reached through Hyperdrive.

| Worker | Reachable |
| --- | --- |
| `lythium-web-staging` | `workers.dev` URL, behind the Cloudflare Access application "Lythium staging (web)" |
| `lythium-api-staging` | Only from the web Worker, through a service binding |
| `lythium-github-app-staging` | `workers.dev` URL, public so GitHub can deliver webhooks |

## Automatic deploys

`.github/workflows/migrate.yml` runs after every CI run on `main` that passes. In order, it:

1. migrates `e2e`
2. migrates `staging`
3. deploys staging: the API, then the webhook service, then the web app
4. migrates `production`, after approval

If a step fails, the steps after it don't run. A failed staging migration stops the deploy.

Each database and the staging deploy has its own queue. A production migration waiting for approval doesn't hold up `e2e` or staging. A run in progress is never cancelled. If several runs are waiting in one queue, only the newest one runs.

## GitHub setup

The `staging` environment in the repository settings needs:

| Name | Kind | Value |
| --- | --- | --- |
| `DB_URL` | Secret | Direct (unpooled) connection string for the Neon `staging` branch |
| `CLOUDFLARE_API_TOKEN` | Secret | API token with **Account › Workers Scripts › Edit** on the Lythium account |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Cloudflare account ID |

## Worker secrets

Worker secrets are stored in Cloudflare, not in GitHub. They must exist before the first deploy, and deploys keep them. To set one, run this from the app's directory:

```
pnpm exec wrangler secret put <NAME> --env staging
```

| Worker | Secrets |
| --- | --- |
| `lythium-web-staging` | `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` |
| `lythium-github-app-staging` | `GITHUB_APP_ID`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_APP_PRIVATE_KEY` (PKCS#8 PEM contents, see `apps/github-app/wrangler.jsonc`) |
| `lythium-api-staging` | None |

## Deploying by hand

Sign in with `pnpm exec wrangler login`, then run:

```
DB_URL=… pnpm --filter @lythium/db migrate
pnpm --filter @lythium/api deploy:staging
pnpm --filter @lythium/github-app deploy:staging
pnpm --filter web deploy:staging
```
