# CLAUDE.md — web

Guidance for Claude Code when working in `apps/web`. See the repo-root `CLAUDE.md` for monorepo-wide conventions.

# What this is

The Lythium review UI: a SvelteKit app that renders a stacked PR diff for review. Svelte 5 (runes), Tailwind 4, `@sveltejs/adapter-cloudflare` v9 (deployed to Cloudflare Workers, config in `wrangler.jsonc`; v10 drops Wrangler for `cloudflare.config.ts`).

Two experimental features are enabled and relied on:

- **Async components** — `compilerOptions.experimental.async` in the `sveltekit(...)` options in `vite.config.ts`; `+page.server.ts` load functions return promises straight through to `{#await}` in markup.
- **SvelteKit remote functions** — `kit.experimental.remoteFunctions`.

Prefer the `svelte5-sveltekit-expert` agent for non-trivial Svelte/SvelteKit work.

# Commands

```
pnpm --filter web dev                       # vite dev
pnpm --filter web check                     # svelte-kit sync + svelte-check (run after changes)
pnpm --filter web build                     # vite build
pnpm --filter web storybook                 # Storybook on :6006
```

Also run `pnpm biome ci` from the repo root. `apps/web` has its own `biome.json` extending the root config.

# Auth flow

GitHub OAuth via `octokit`'s `OAuthApp` (`src/lib/server/octokit.ts`), configured from `$app/env/private` (variables are declared in `src/env.ts`):
`GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`. The API base URL is `API_URL`. All three are private and read at runtime, so secrets aren't baked into the build.

Call the API with the load event's `fetch`, never the global one: in deployed environments the API has no public URL, and `handleFetch` in `src/hooks.server.ts` sends `API_URL` requests through the `API` service binding. Without the binding (local dev) they go over HTTP.

Login is `GET /auth/github/login?redirectTo=/path` (sets single-use `oauth_state` + `oauth_return` cookies, redirects to GitHub) then `GET /auth/github/callback` (verifies state, exchanges the code, checks `GET /user`, sets the `token` cookie, redirects to the relative return path; failures use SvelteKit `error()`). When the optional `GITHUB_OAUTH_ORIGINS` is set (staging, see `docs/staging.md`), both steps send `<request origin>/auth/github/callback` as `redirect_uri` if the origin is listed exactly, and refuse other origins; unset, no `redirect_uri` is sent. All logic lives in `src/lib/server/oauth.ts` and is unit-tested in `oauth.spec.ts`.

Signed-out visits to protected pages redirect to the public sign-in page `/login?redirectTo=<path+query>` (its "Login with GitHub" button starts the flow above). `POST /logout` clears the `token` cookie and redirects to `/login`; it does not revoke the GitHub authorization. Session helpers (`requireToken`, `expireSession`, `fetchViewer`, `returnTarget`) live in `src/lib/server/session.ts`.

The user's access token lives in a `token` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` outside dev). `src/hooks.server.ts` reads it on **every** request and constructs a per-request `Octokit` on `event.locals.octokit` (typed in `src/app.d.ts`). Server load functions use either `locals.octokit` (for GitHub calls) or read the `token` cookie directly to call the Lythium API with a `Bearer` header.

# Routes

Protected pages live in the `(app)` route group. Its `+layout.server.ts` sets `cache-control: private, no-store`, redirects signed-out visits, and loads the GitHub account (name/login/avatar only) for the app header; each protected `+page.server.ts` also calls `requireToken` before fetching, because layout and page loads run in parallel. An API/GitHub 401 means the session is over (`expireSession` clears the cookie and redirects with `reason=expired`); 403/429/5xx are surfaced as errors without signing out. `/login` and `/logout` are outside the group.

- `/pr/[owner]/[repo]/[number]` — the stacked-diff view. `+page.server.ts` calls `${API_URL}/repos/github/{owner}/{repo}/pr/{number}/diff` (source hard-coded to `github` for now), mapping API 401/404/429/other to SvelteKit `error()`. `+page.svelte` shows the requested PR only: a top bar, links to the PRs below it in the stack, and `<ReviewWorkspace>` (file tree, filter and one `DiffCard` per file). `<PrInfoPanel>` gets the PR details and checks as streamed promises that resolve to null on failure, so they never block or fail the page. Patch parsing and the file tree model are plain functions in `src/lib/review/`.
- Stack section (LYT-157): `<PrInfoPanel>` shows `<StackSection>` with the whole stack from the API's `…/stack` (streamed as `stackSummary`, null on failure). It is hidden for a PR on its own. "Manage stack in CLI" copies `ly checkout <branch>`; `checkoutCommand` (`src/lib/review/stackCommand.ts`) refuses branch names a shell could interpret, since whoever opens a PR picks them. The row of links above the diff stays, for when the panel is collapsed or hidden.
- PR description (LYT-152): the details' `body_html` is GitHub's rendered and sanitized Markdown. `readDescription` (`src/lib/review/description.ts`, browser only) picks the preview line and images and drops the stack section `ly submit` adds. `<DescriptionPreview>` is the row above the review; it opens `<DescriptionDrawer>`, which renders the HTML through `<Markdown>`. Only ever pass `<Markdown>` HTML that GitHub rendered. Once the row scrolls out of view (`topEdge`, `src/lib/topEdge.ts`) a Description button in the title row opens the same drawer.
- Sticky layers: the title row sticks to the top and the page publishes its measured height as `--sticky-top`. `<ReviewWorkspace>` sticks its review bar below that and publishes `--sticky-offset` (title row + bar), where `<DiffCard>` headers stick. Anything that sticks or is scrolled to must use these, not `0`.
- Guided review (LYT-48): `+page.svelte` builds a `GuidedReviewState` (`src/lib/review/guidedReview.svelte.ts`) for the diff's head sha, which the browser loads through `[number]/guided/…` endpoints (groups, progress, reviewed marks, review comments, replies, Finish Review). Each forwards to the API with the session token via `forwardToApi` (`src/lib/server/apiProxy.ts`), passing on error codes such as `stale_head`. `<GuidedReview>` shows the groups in saved order and falls back to `<ReviewWorkspace>` when there are none or they fail to load. New comments and replies stay in the reviewer's pending GitHub review until Finish Review submits it. Guided cards' Viewed checkboxes (LYT-159) are page-only marks on `GuidedReviewState`, keyed by group (or unassigned) and entry key, never saved and separate from the all-files marks; groups already reviewed on load start ticked, and a saved Mark Group as Reviewed ticks that group's cards.
- Walkthrough invitation (LYT-107): when groups load successfully and are empty for the head on screen, `<GuidedReview>` shows a dismissible invitation ("Generate with AI" / "Group manually", each opening the panels below on that mode; AI still runs only on Generate) if the groups response says `canEdit`, and a note naming who to ask otherwise. A failed groups load (503 included) never shows either. Dismissal is kept in `localStorage` per PR and head, so a push brings it back; until then whoever can edit gets a plain "Create review groups" button instead. `?stack=10,11,12` (from `ly submit`, parsed by `src/lib/review/stackNav.ts`) adds a "Submitted stack" nav with previous/next links that keep the query; it is navigation only.
- Grouping panels (LYT-49): the invitation's buttons (no groups yet) or "Edit groups" (sidebar) open `<GroupingPanel>` in place of the review; state lives in `GroupingEditor` (`src/lib/review/groupingEditor.svelte.ts`, pure helpers in `grouping.ts`). Guided generates a preview through `guided/groups/generate` and saves nothing until accepted, which is `PUT guided/groups` with `source: 'ai'` and needs an explicit confirmation when it would replace saved groups. A directory fallback is labelled as such, never as AI. Manual saves each action straight away (`POST guided/groups`, `PATCH guided/groups/[group_id]` with `addFiles`); ranges are new-file lines, and deleted files or files without a patch can only be added whole. Accepting shows the groups the `PUT` returns; after a manual save the groups are read again. Permission (403), stale head and availability are the API's call; a 403 turns the panels' writes off.
- Inline comments in the all-files view: with `comments`, `<ReviewWorkspace>` passes each file's threads to `<DiffCard>`, which renders rows through `<ShikiHunk>` instead of `<DiffLine>`. `commentTransformer` (`src/lib/highlight/`) is a Shiki transformer that marks each line with its GitHub side and line and leaves empty slots where threads are mounted as components, never as HTML. `levelRows` (`src/lib/review/`) keeps both halves of the side-by-side layout level.
- Unchanged files (LYT-119): in the all-files view (`<ReviewWorkspace contextFiles>`), a reviewer can browse the repository root or a changed folder (by its full path) and open a file the PR didn't change as read-only text (`<ContextFileCard>`). `ContextBrowser` (`src/lib/review/contextBrowser.svelte.ts`) lists a folder only when asked and reads a file only when picked, through `[number]/context/tree|file` (`forwardToApi`, passing on only `sha` and `path`). A changed path always opens its diff; context files never count as changed, get Viewed marks, or offer comments. A new PR or head gets a new `ContextBrowser`, and late answers are dropped.
- Response types come from the API package: `import type { StackDiffResponse } from '@lythium/api/types'`.

Some route files (`/+page.server.ts`, `/auth/github/callback`) are still scaffolding — hard-coded repos, `console.info` debugging. Don't copy those as patterns.

# Components

`src/components/<name>/`:

- `<name>.svelte` — the component
- `<name>.stories.svelte` — Storybook story (`@storybook/addon-svelte-csf`)
- `<name>.svelte.ts` — rune-based logic / shared reactive state where the component needs it

Import components via the `#components/*` subpath import (e.g. `#components/toast/toastPortal.svelte`) and shared code via `#lib/*`. Both are declared in `package.json` `imports`; SvelteKit 3 no longer provides `$lib`.

Shared reactive singletons follow a "module-level rune container" pattern — e.g. `command/command.svelte.ts` exports a `CommandRegistry` backed by `SvelteMap` + `$derived`; `toast/toastState.svelte.ts` exports a `SvelteSet` of toasts with a `registerToast` that returns a disposer. New global UI state should follow the same shape.

The root `+layout.svelte` mounts `<ToastPortal>`; `(app)/+layout.svelte` adds `<Rail>` and `<AppHeader>` around signed-in pages. `<Command>` (command palette) is mounted only by the review page, `(app)/pr/[owner]/[repo]/[number]/+page.svelte`, so its shortcut does nothing elsewhere.

Keyboard shortcuts use TanStack Hotkeys (`@tanstack/svelte-hotkeys`); don't add `keydown` listeners for them. Declare each one in `src/lib/hotkeys/appHotkeys.ts` (use `Mod` for ⌘/Ctrl), then call `createHotkey(appHotkeys['<id>'], callback)` in the component that owns the action, or `createHotkeyAttachment` for one that only applies inside an element. Show labels with `getFormatForDisplay()`, never hard-coded key names. The root layout provides the catalog and the visitor's platform, which `+layout.server.ts` reads from the user agent. `appHotkeys.spec.ts` fails if two shortcuts conflict.

Review-page keys (LYT-126) are bound in `<ReviewHotkeys>` and act through `ReviewNavigator` (`src/lib/review/reviewNavigator.svelte.ts`), which the PR page provides as context. `<ReviewWorkspace>` and `<GuidedReview>` register their visible cards with it; it only moves a cursor (`data-review-cursor`, styled in `app.css`), opens and closes cards and opens a line's comment box, and never saves. `keyBelongsElsewhere` leaves keys to text fields, open dialogs and focused controls.

Key deps: `lucide-svelte` (icons), `cva` (variant classes), `arktype` (runtime validation), `runed` (Svelte utilities).

# Styling

Use the theme variables for every color, font size, font weight and border radius, in both `<style>` blocks and Tailwind classes. Don't write raw values such as `#21262d`, `font-size: 12px` or `text-[11px]`.

- Colors: the `--color-*-token` variables in `src/app.css`. They already handle light and dark, so components rarely need their own `light-dark()`.
- Type and shape: Tailwind's `--text-*`, `--font-weight-*` and `--radius-*`.
- Pick a token by what it is for, not because its value happens to match. If none fits, add one to `src/app.css` named for its purpose.
- Give component-level variables full names that explain themselves: `--inbox-text-secondary`, not `--i-fg-2`.
- When a Figma design gives a raw value, map it to the matching token.

`src/lib/hardCodedStyles.spec.ts` fails when a component gains a hard-coded value. Don't raise the counts in `hardCodedStyles.allowed.json` to get past it; lower them when you remove values. In component tests, compare colors with `token()` from `#lib/testing/token.ts`.

# Tests

Vitest, two projects defined in `vite.config.ts`:

| project | environment | matches | notes |
|---|---|---|---|
| **client** | browser (Playwright/Chromium) | `src/**/*.svelte.{test,spec}.{js,ts}` | excludes `src/lib/server/**`; setup `vitest-setup-client.ts` |
| **server** | node | other `src/**/*.{test,spec}.{js,ts}` | |

`expect.requireAssertions` is on — every test must assert at least once. Component tests use `vitest-browser-svelte` (`render` + `page.getByRole` + `expect.element(...)`).

```
pnpm --filter web test                                                # unit once + e2e
pnpm --filter web test:unit                                           # vitest watch
pnpm --filter web test:unit -- --run                                  # vitest once
pnpm --filter web test:unit -- --run src/routes/page.svelte.spec.ts   # single file
pnpm --filter web test:unit -- --run -t "should render h1"            # single test
pnpm --filter web test:e2e                                            # Playwright; builds + previews on :4173, specs in e2e/
```
