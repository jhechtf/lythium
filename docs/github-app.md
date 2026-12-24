# GitHub App settings

Lythium uses a GitHub App for two jobs:

1. **Webhooks** (`apps/github-app`): receives PR events and mirrors PR and stack data into the database.
2. **User sign-in** (web app, planned): GitHub OAuth through the App's user-to-server flow, so the API can call GitHub with the caller's token (`Authorization: Bearer`).

This page is the source of truth for the App's configuration, so the App can be recreated. It contains no secrets. Local setup steps (LYT-5) should link here.

## Settings

### Repository permissions

| Permission | Access | Needed by |
| --- | --- | --- |
| Metadata | Read | Always on |
| Pull requests | Read and write | Details, comments, reviews, merge (LYT-53, 56, 57, 58) |
| Contents | Read and write | Compare/diff (existing endpoint); merge and branch deletion (LYT-58) |
| Checks | Read | PR checks (LYT-55) |
| Commit statuses | Read | PR checks for repos that use statuses (LYT-55) |

No organization or account permissions. Add more only when a ticket needs them.

### Subscribed events

- Pull request (handled today: `opened`, `edited`, `synchronize`, `reopened`, `closed`)
- Pull request review (reserved for review state sync)
- Pull request review comment (reserved for comment sync)
- Check run (reserved for CI status sync)

The webhook service currently handles only `pull_request`. The other events can be subscribed to now so adding handlers later does not trigger a permissions re-approval.

### URLs

| Field | Local dev | Production |
| --- | --- | --- |
| Callback URL | `http://localhost:5173/auth/github/callback` | `https://<production web origin>/auth/github/callback` |
| Setup URL | `http://localhost:5173/auth/github/installed` | `https://<production web origin>/auth/github/installed` |
| Webhook URL | smee.io channel URL (see below) | `https://<production webhook host>/webhook` |

Setup URL is where users land after installing the App. Enable "Redirect on update". The web app does not serve `/auth/github/installed` yet, and GitHub ignores the Setup URL while "Request user authorization (OAuth) during installation" is on (it sends users to the Callback URL instead). Update this page if either changes.

### When the App is missing on a repo

GitHub answers 404 for a pull request that doesn't exist, for a repository the signed-in user can't see, and for a repository the App isn't installed on, and the API passes that 404 through unchanged. The review page (`/pr/[owner]/[repo]/[number]`) therefore can't tell these apart and doesn't try: every 404 returns HTTP 404 with the same "Pull request not found" page, which asks the user to check the URL and their access and, if the repo uses Lythium, to make sure the App is installed and configured for it. Its "Try again" link reloads the same PR with the user's own token. The web app has no configured install URL, so the page doesn't link to the App's install page.

To check this by hand on an environment's App: sign in, open a PR on a repo the App is installed on (loads normally), then a PR number that doesn't exist and a PR on a repo the App isn't installed on. Both should show the same 404 page.

### Other options

- **Expire user authorization tokens:** on. The web app must refresh tokens (LYT-66).
- **Request user authorization (OAuth) during installation:** on.
- **Device flow:** on. `ly auth login` uses it. Set the App's client ID as `DEFAULT_CLIENT_ID` in `packages/cli/src/providers/github.ts`, or export `LY_GITHUB_CLIENT_ID` to point the CLI at another App (e.g. the dev App).
- **Webhook secret:** set. Must match `GITHUB_WEBHOOK_SECRET`.
- **Where can this App be installed:** any account, once production is ready. Use "Only on this account" while developing.

## Environments

Use two Apps: a development App and a production App. A single App has one callback URL list and one webhook URL, so sharing it makes local callbacks and the smee webhook collide with production.

| | Development App | Production App |
| --- | --- | --- |
| Name | `Lythium (dev)` | `Lythium` |
| Installable by | Owner only | Anyone |
| Webhook URL | smee.io channel | Production `/webhook` |
| Callback URL | `localhost:5173` | Production web origin |

### Environment variables

Each environment gets its own App, so values differ per environment. Never commit them.
A template is in [`apps/github-app/.env.example`](../apps/github-app/.env.example).

| Variable | Used by | Notes |
| --- | --- | --- |
| `GITHUB_APP_ID` | `apps/github-app` | App ID, shown on the App's settings page |
| `GITHUB_APP_PRIVATE_KEY` | `apps/github-app` | **Path** to the downloaded `.pem` file |
| `GITHUB_WEBHOOK_SECRET` | `apps/github-app` | Same value as the App's webhook secret |
| `SMEE_PROXY` | `apps/github-app` | Dev only. Your smee.io channel URL |
| `DATABASE_URL` | `apps/github-app` | Postgres connection string |
| `PORT` | `apps/github-app` | Defaults to 3001 |

The OAuth client ID and secret variables will be added by the login ticket (LYT-64).

### Local setup

1. Create the development App under your account (Settings, Developer settings, GitHub Apps) with the settings above.
2. Create a channel at <https://smee.io/new> and use its URL as both the App's webhook URL and `SMEE_PROXY`.
3. Generate a private key, save the `.pem` outside the repo, and point `GITHUB_APP_PRIVATE_KEY` at it.
4. Install the App on a test repository.
5. Run `pnpm --filter @lythium/github-app dev`. In dev (`NODE_ENV` not `production`) the service forwards smee events to `http://localhost:3001/webhook`.

## Changing settings

Changing permissions makes GitHub ask every existing installation to accept the new permissions, and the App has no access to new permissions until they do. Apply permission changes before real users install, and batch them.
