# CLAUDE.md — `ly` CLI

Guidance for Claude Code when working in `packages/cli`. See the repo-root `CLAUDE.md` for monorepo-wide conventions.

# What this is

`@lythium/cli` — the `ly` command: an open-source, git-compatible stacked-diff workflow. Node 24, TypeScript, built with tsdown to `dist/index.mjs` (the `ly` bin).

# Commands

```
pnpm --filter @lythium/cli build     # rebuild after changing CLI source (tsdown → dist/index.mjs)
cd packages/cli && pnpm link         # (re)link `ly` globally if the command is missing
```

`ly` is linked globally via `pnpm link`. Changes to `src/` do **not** take effect until you rebuild. Run `pnpm biome ci` from the repo root when done.

`ly --debug <cmd>` prints every underlying git command to stderr — use it when diagnosing stack/rebase behavior.

`ly --version` prints the version and the commit it was built from, e.g. `0.1.0 (23651b463)`; `-dirty` means the CLI had uncommitted changes. `tsdown.config.ts` bakes the commit in at build time, so Turbo doesn't cache this package's `build` (`turbo.json`).

# Architecture

Built with Commander. Each subcommand is a module under `src/commands/` that calls `program.command(...)` as an import side effect; `src/index.ts` wires them up by importing each one and then calling `program.parse`.

- **`src/store.ts`** — persistent state at `<gitCommonDir>/ly/meta.json`:
  `{ trunk, branches: { [name]: { parent, base?, prNumber?, prUrl? } } }`.
  The path is anchored to `git rev-parse --git-common-dir` (not `<repoRoot>/.git`) so a bare
  clone works and every linked worktree shares one store.
  A pure parent-pointer graph — no ordering is stored. `load()` throws `LyError` if the repo
  isn't initialized, if the file isn't valid JSON, or if it isn't a well-formed store;
  commands catch it and exit non-zero. `save()` writes to a sibling temp file and `rename`s
  it into place, so an interrupted write can't leave a partial `meta.json`. There is still
  **no cross-process lock** — two `ly` commands doing read-modify-write concurrently (e.g. in
  two worktrees) can lose an update; a lockfile is a planned follow-up.
- **`src/stack.ts`** — derives structure from the store: `getAncestors` / `getStack` / `getAllDescendants` (BFS, parent always before child), tree rendering for `ly log`, and the PR-body **stack section**: a markdown block fenced by the HTML comments `STACK_START` / `STACK_END`. `ly sync --rebuild` parses that same section back out of open PRs to reconstruct the store, so the format here is a serialization contract, not just display — change both the writer (`buildStackSection`) and the reader (`parseStackSection` in `commands/sync.ts`) together.
- **`src/restack.ts`** — the one restack loop shared by `modify`, `restack` and `sync`. `base` in the store is the parent tip a branch was last stacked on; a restack runs `git rebase --onto <parent> <base>` so a rewritten parent's old commits aren't replayed. Call `recordBases` **before** rewriting or moving any parent. `base` is ignored when it is no longer an ancestor of the branch (rebased outside `ly`) and is absent in older stores; both fall back to a plain `git rebase <parent>`. On a conflict the rebase is left in progress, the store is saved, and the error lists the steps to finish.
- **`src/git.ts`** — all git goes through here. `git(cmd)` uses `execSync` (shell); `gitArgs(args)` uses `execFileSync` (argv, no shell) — use `gitArgs` for any value that is not a trusted, validated ref. Errors are wrapped as `GitError` from stderr. `forceRebase(branch, onto, returnTo)` is the per-branch rebase behind `src/restack.ts`; it returns to `returnTo` afterwards, except on conflicts, where it throws `RebaseConflictError` and stays in the stopped rebase. Worktree helpers: `isBareRepo`, `gitCommonDir`, `listWorktrees`.
- **`src/worktree.ts`** — bare-clone / multi-worktree handling. `assertBranchesAvailable` / `guardBranchesAvailable` throw (or print + exit) when a branch is checked out in another worktree; branch-mutating commands (`checkout`, `up`/`down`, `modify`, `restack`, `sync`) call this **before** touching anything, so a shared branch can't leave the stack half-restacked. `describeWorktreeLayout` powers the informational note `ly init` prints in a multi-worktree setup.
- **Auth** — `src/auth.ts` (commands), `src/credentials.ts` (storage), `src/auth-token.ts` (lookup + renewal), `src/providers/github.ts` (GitHub URLs, client ID, device flow). `ly auth login` runs GitHub App device flow (one-time code, works over SSH); `ly auth login --with-token` takes a PAT (scopes `repo`, `read:user`) from stdin when piped, else prompts. Credentials live in `conf` (project `lythium`) under `credentials`, keyed `provider:host`, each `kind: 'pat' | 'device'`. A legacy top-level `githubToken` reads as a github.com PAT and is dropped on the next write. Commands that call GitHub get their token from `resolveToken()`, which renews device tokens near expiry (8h access / 6mo refresh; GitHub rotates both). `resolveAuth()` returns the token with the credential it came from; `ly submit` uses the credential kind to check, for device logins, that the App is installed on the repo with PR write access (`appAccess`), since a device token can read any public repo. The App client ID is `DEFAULT_CLIENT_ID` in `providers/github.ts`, overridable with `LY_GITHUB_CLIENT_ID` (e.g. for the dev App). `LY_GITHUB_API_URL` overrides the REST API base (tests use it to force a network failure). All GitHub calls use `undici` `fetch` with a `lythium-cli` User-Agent.

# Command behaviors

- `ly init` — records `trunk` (auto-detects `main`/`master`, else prompts), creates the store. Refuses if already initialized or not a git repo.
- `ly log` — the **default** command (bare `ly`); renders the stack tree. `-s/--short` shows only the current lineage.
- `ly create [branch]` — new branch stacked on current HEAD; commits staged changes, or makes an empty commit if nothing is staged; records `parent`. `--no-sign` skips commit signing (bypasses `commit.gpgsign`).
- `ly track [branch]` — start tracking an existing branch; prompts for its parent.
- `ly untrack [branch]` — drop a branch from the store (warns about orphaned children; does not touch git).
- `ly checkout [branch]` (alias `ly co`) — switch to a tracked branch; interactive picker when no arg.
- `ly up` / `ly down` — move to a child (prompts if several) / to the parent branch.
- `ly modify` — amends the current branch, then restacks all descendants automatically (`restackBranches`, then return to the branch). Also accepts `--no-sign`.
- `ly restack` — rebases descendants onto their recorded parents to repair alignment. `--all` does every tracked branch.
- `ly submit` — two phases: (1) push each target branch and create/update its PR so all PR numbers are known, saving the store after each; (2) rewrite every target PR body's stack section so they cross-link. `--stack` submits the whole stack; `--draft`, `--title`, `--body` as expected. Afterwards it prints a Lythium review link (`src/review-link.ts`): the first PR this submit created, else the bottom PR, with `?stack=<numbers bottom to top>` when more than one PR was submitted (at most 50, the web app's limit). The web origin defaults to the local web app (`http://localhost:5173`); `LY_REVIEW_URL` overrides it with a bare http(s) origin (anything else skips the link with a warning). The browser opens only when a PR was created, stdin and stdout are TTYs, `CI` isn't set, and `--no-open` wasn't passed; the opener runs without a shell and a launch failure only warns.
- `ly sync` — fetch; fast-forward local trunk (**aborts** if trunk can't fast-forward — a stale trunk would corrupt the restack); detect branches merged into `origin/<trunk>`; prompt to delete them, reparenting their children to the deleted branch's parent; restack everything else. `--rebuild` first reconstructs the store from open PRs' stack sections (use when moving to a new machine).

# Testing

`pnpm --filter @lythium/cli test` (Vitest; `pretest` rebuilds `dist/`). Unit specs mock `node:child_process` / `./git.ts`; the `commands.test.ts` / `submit-sync.test.ts` specs shell out to the built `ly` against a scratch repo via `src/__tests__/helpers/repo.ts`.
