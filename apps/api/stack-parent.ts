import { type FetchResult, githubFetch } from './github.ts';
import type { GithubPRFull } from './pr-details.ts';
import type { MergeBlocker } from './types.ts';

/**
 * Who is this PR's stack parent, and is it merged? Shared by the PR details
 * route (which degrades a failed lookup to "no parent") and the merge route
 * (which refuses to merge unless the answer is certain).
 *
 * Two sources, checked against each other:
 *
 * 1. The stack footer `ly submit` writes into every PR body
 *    (`buildStackSection` in `packages/cli/src/stack.ts`): trunk, ancestors,
 *    the current PR (marked `← this PR`), then descendants. The entry right
 *    before the current one is the immediate parent. It names the parent
 *    even when that PR is closed or merged, which a live lookup can't tell
 *    apart from history. But the footer is written after the PR's base, and a
 *    failure to write it is non-fatal, so it can be stale: it is only trusted
 *    when it agrees with the PR's live `base.ref`.
 * 2. The live base: the parent is the PR whose head is this PR's `base.ref`,
 *    in the base repository. Without a footer this is the only source.
 *
 * Disagreement, or an answer that would need guessing among historical PRs,
 * is `unresolved` (fail closed), never a pick.
 */

/** One entry of the stack footer, in order. */
export type StackFooterEntry =
  | { kind: 'trunk'; branch: string; current: boolean }
  | { kind: 'pr'; branch: string; number: number; current: boolean }
  /** A branch in the stack without a PR yet (not submitted). */
  | { kind: 'branch'; branch: string; current: boolean };

export const STACK_START = '<!-- lythium-stack-start -->';
export const STACK_END = '<!-- lythium-stack-end -->';

const CURRENT_RE = /^\*\*(.*)\s*←\s*this PR\*\*$/;
const TRUNK_RE = /^`([^`]+)`\s+\(trunk\)$/;
const PR_RE = /^\[([^\]]+)\]\([^)\s]+\)\s+\(#([1-9]\d{0,9})\)$/;
const BRANCH_RE = /^`([^`]+)`$/;

/**
 * Parse the stack footer, keeping every entry in order (trunk and
 * unsubmitted branches included, so the entry before the current one really
 * is its parent). Null when the body has no footer; `{ error }` when it has
 * one that can't be read.
 */
export function parseStackFooter(
  body: string | null | undefined,
): StackFooterEntry[] | { error: string } | null {
  if (!body) return null;
  const start = body.indexOf(STACK_START);
  if (start === -1) return null;
  const end = body.indexOf(STACK_END, start);
  if (end === -1) return { error: 'stack metadata is not terminated' };

  const entries: StackFooterEntry[] = [];
  const lines = body
    .slice(start + STACK_START.length, end)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('- '));
  for (const line of lines) {
    let text = line.slice(2).trim();
    const marked = CURRENT_RE.exec(text);
    const current = marked !== null;
    if (marked) text = marked[1].trim();
    const trunk = TRUNK_RE.exec(text);
    const pr = PR_RE.exec(text);
    const branch = BRANCH_RE.exec(text);
    if (trunk) entries.push({ kind: 'trunk', branch: trunk[1], current });
    else if (pr) {
      entries.push({
        kind: 'pr',
        branch: pr[1],
        number: Number(pr[2]),
        current,
      });
    } else if (branch)
      entries.push({ kind: 'branch', branch: branch[1], current });
    else return { error: `unreadable stack entry: ${line.slice(0, 200)}` };
  }
  return entries;
}

/** The repository a PR's head or base lives in, as GitHub reports it. */
export interface GithubRepoRef {
  name: string;
  full_name?: string;
  default_branch?: string;
  owner: { login: string } | null;
}

/** A PR in a `GET /pulls` list, or `GET /pulls/{n}`. */
interface GithubPRSummary {
  number: number;
  state?: string;
  merged?: boolean;
  merged_at?: string | null;
  head?: { ref?: string };
}

const isMerged = (p: GithubPRSummary) => p.merged === true || !!p.merged_at;

export type ParentResolution =
  /** No unmerged parent: stacked on trunk, or the parent is merged. */
  | { kind: 'none' }
  /** The parent isn't merged (open, closed without merging, or unsubmitted). */
  | { kind: 'unmerged'; number: number | null; blocker: MergeBlocker }
  /** The parent is known to be merged but the PR still targets its branch. */
  | { kind: 'stale_base'; number: number; blocker: MergeBlocker }
  /** The sources disagree, or the answer would be a guess. */
  | { kind: 'unresolved'; blocker: MergeBlocker }
  /** A GitHub lookup failed; nothing is known. */
  | { kind: 'lookup_failed'; result: FetchResult };

const unresolved = (detail: string): ParentResolution => ({
  kind: 'unresolved',
  blocker: { reason: 'parent_unresolved', detail },
});

const unmergedPR = (number: number, closed: boolean): ParentResolution => ({
  kind: 'unmerged',
  number,
  blocker: {
    reason: 'blocked_by_parent',
    detail: closed ? `#${number} (closed without merging)` : `#${number}`,
  },
});

/** PRs per lookup page; a full page means the list may go on. */
const LOOKUP_PAGE = 100;

/**
 * The live answer from `base.ref` alone: the PR(s) in the base repository
 * whose head is that branch.
 * Open PRs are read first (`state=open`); closed history only when none is
 * open, so an open parent on a later page of history can't be missed.
 * - an open one → `unmerged` (it would be merged into an unmerged branch)
 * - none open, at least one merged → `none` (a long-lived branch such as a
 *   release branch can have had PRs; only the footer says which was the parent)
 * - none open, a full page of closed ones with none merged → `unresolved`
 * - only closed-unmerged ones → `unresolved` (which one was the parent is a
 *   guess)
 * - none at all → `no_pr` (no parent, unless the footer names an unsubmitted
 *   branch)
 */
async function liveParent(
  pr: GithubPRFull,
  token: string,
  base: string,
  routeOwner: string,
): Promise<ParentResolution | { kind: 'no_pr' }> {
  const baseRef = pr.base.ref;
  const defaultBranch = pr.base.repo?.default_branch;
  if (defaultBranch !== undefined && baseRef === defaultBranch) {
    return { kind: 'none' };
  }
  // Same-repo stacks: the parent's head lives in the base repository.
  const owner = pr.base.repo?.owner?.login ?? routeOwner;
  const lookup = async (state: 'open' | 'closed') => {
    const result = await githubFetch(
      `${base}/pulls?head=${encodeURIComponent(owner)}:${encodeURIComponent(baseRef)}&state=${state}&per_page=${LOOKUP_PAGE}`,
      token,
    );
    if (!result.ok) return { ok: false as const, result };
    if (!Array.isArray(result.data)) {
      return {
        ok: false as const,
        result: { ...result, ok: false, status: 502 },
      };
    }
    const page = result.data as GithubPRSummary[];
    return {
      ok: true as const,
      full: page.length >= LOOKUP_PAGE,
      list: page.filter(
        (p) => p && typeof p.number === 'number' && p.number !== pr.number,
      ),
    };
  };

  // Open PRs first: the only ones that block, and few even on a busy branch.
  // Everything this query returns counts as open (fail closed), so a full
  // page still blocks on the PRs it shows.
  const opened = await lookup('open');
  if (!opened.ok) {
    return { kind: 'lookup_failed', result: opened.result };
  }
  if (opened.list.length > 0) {
    return {
      kind: 'unmerged',
      number: opened.list[0].number,
      blocker: {
        reason: 'blocked_by_parent',
        detail: opened.list.map((p) => `#${p.number}`).join(', '),
      },
    };
  }

  // Nothing open: closed history decides. One merged PR is enough, even on a
  // full page.
  const closed = await lookup('closed');
  if (!closed.ok) {
    return { kind: 'lookup_failed', result: closed.result };
  }
  if (closed.list.some(isMerged)) return { kind: 'none' };
  // A full page with nothing merged: a merged one could be on a later page.
  if (closed.full) {
    return unresolved(`too many pull requests from \`${baseRef}\` to check`);
  }
  if (closed.list.length > 0) {
    return unresolved(
      `\`${baseRef}\` only has pull requests closed without merging (${closed.list
        .map((p) => `#${p.number}`)
        .join(', ')})`,
    );
  }
  return { kind: 'no_pr' };
}

/**
 * Resolve the PR's stack parent. Call it for open PRs only: a closed or
 * merged PR has nothing left to block.
 */
export async function resolveParent(
  pr: GithubPRFull,
  token: string,
  base: string,
  routeOwner: string,
): Promise<ParentResolution> {
  const baseRef = pr.base.ref;
  const live = async () => {
    const r = await liveParent(pr, token, base, routeOwner);
    return r.kind === 'no_pr' ? ({ kind: 'none' } as const) : r;
  };

  const footer = parseStackFooter(pr.body);
  if (footer === null) return live();
  if ('error' in footer) return unresolved(footer.error);

  const at = footer.findIndex((e) => e.current);
  if (at === -1 || footer.findIndex((e, i) => e.current && i > at) !== -1) {
    return unresolved('stack metadata must mark exactly one entry as this PR');
  }
  const self = footer[at];
  if (self.kind !== 'pr' || self.number !== pr.number) {
    return unresolved('stack metadata describes a different pull request');
  }
  const parent = footer[at - 1];
  if (!parent) return unresolved('stack metadata has no parent entry');

  if (parent.kind === 'trunk') {
    // The body is author-editable: confirm "trunk" against GitHub (free for
    // the default branch, which `liveParent` short-circuits).
    if (parent.branch === baseRef) return live();
    return unresolved(
      `stack metadata says the parent is trunk \`${parent.branch}\`, but the PR targets \`${baseRef}\``,
    );
  }

  if (parent.kind === 'branch') {
    if (parent.branch !== baseRef) {
      return unresolved(
        `stack metadata says the parent is \`${parent.branch}\`, but the PR targets \`${baseRef}\``,
      );
    }
    const r = await liveParent(pr, token, base, routeOwner);
    if (r.kind !== 'no_pr') return r;
    return {
      kind: 'unmerged',
      number: null,
      blocker: {
        reason: 'blocked_by_parent',
        detail: `\`${parent.branch}\` (not submitted)`,
      },
    };
  }

  const got = await githubFetch(`${base}/pulls/${parent.number}`, token);
  if (!got.ok) {
    return got.status === 404
      ? unresolved(`parent #${parent.number} was not found`)
      : { kind: 'lookup_failed', result: got };
  }
  const p = got.data as GithubPRSummary | null;
  if (typeof p?.head?.ref !== 'string' || typeof p.state !== 'string') {
    return {
      kind: 'lookup_failed',
      result: { ...got, ok: false, status: 502 },
    };
  }
  if (p.head.ref !== parent.branch) {
    return unresolved(
      `stack metadata says #${parent.number} is \`${parent.branch}\`, but its branch is \`${p.head.ref}\``,
    );
  }
  if (!isMerged(p)) {
    // Merging now would land on the parent's unmerged branch.
    if (parent.branch === baseRef) {
      return unmergedPR(parent.number, p.state === 'closed');
    }
    return unresolved(
      `stack metadata says the parent is #${parent.number} (\`${parent.branch}\`), but the PR targets \`${baseRef}\``,
    );
  }
  if (parent.branch === baseRef) {
    // The parent landed, but this PR would merge into its old branch, not
    // into what the parent merged into.
    return {
      kind: 'stale_base',
      number: parent.number,
      blocker: {
        reason: 'stale_base',
        detail: `#${parent.number} is merged; retarget this PR before merging`,
      },
    };
  }
  // Parent merged and the PR has been retargeted: whatever it targets now
  // decides (usually trunk).
  return live();
}

/**
 * The resolution as `computeMergeStatus` inputs. A lookup failure becomes no
 * parent: right for the details route (it stays readable); the merge route
 * must fail on `lookup_failed` before calling this.
 */
export function parentForDetails(r: ParentResolution | null): {
  parentPr: number | null;
  parentBlocker: MergeBlocker | null;
} {
  if (!r || r.kind === 'none' || r.kind === 'lookup_failed') {
    return { parentPr: null, parentBlocker: null };
  }
  return {
    parentPr: r.kind === 'unresolved' ? null : r.number,
    parentBlocker: r.blocker,
  };
}
