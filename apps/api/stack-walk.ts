import { type FetchResult, githubFetch } from './github.ts';
import type { GithubRepoRef } from './stack-parent.ts';

/**
 * Walking a PR stack through GitHub's open PRs: a PR's parent is the PR whose
 * head is its `base.ref`, its children are the PRs whose base is its head.
 * Shared by the diff route (parents only) and the stack summary (both ways).
 */

/**
 * Most PRs in a stack, the starting one included. It also bounds GitHub
 * calls: each PR is looked up at most once in each direction.
 */
export const MAX_STACK_DEPTH = 20;

/** The fields of a PR that the walk and the diff route read. */
export interface GithubPR {
  number: number;
  title: string;
  html_url: string;
  head: {
    ref: string;
    sha: string;
    label: string;
    /** Null when the head repository (e.g. a fork) was deleted. */
    repo?: GithubRepoRef | null;
  };
  base: {
    ref: string;
    sha: string;
    label: string;
    repo?: GithubRepoRef | null;
  };
}

/**
 * Open PRs below `start`, bottom to top (`start` not included). Where several
 * open PRs share the parent branch, GitHub's first one is followed.
 *
 * `failed` is the lookup that ended the walk early, if one did: the parents
 * found so far are still returned, and the caller decides whether a partial
 * answer will do. `truncated` means the walk hit `MAX_STACK_DEPTH`, so there
 * may be more PRs below.
 */
export async function walkParents(
  start: GithubPR,
  token: string,
  base: string,
  owner: string,
  opts: {
    /** A branch that is never a stack branch, whatever PRs come from it. */
    trunk?: string;
  } = {},
): Promise<{ parents: GithubPR[]; truncated: boolean; failed?: FetchResult }> {
  const parents: GithubPR[] = [];
  const seen = new Set([start.number]);
  let current = start;
  while (current.base.ref !== opts.trunk) {
    const result = await githubFetch(
      `${base}/pulls?head=${encodeURIComponent(owner)}:${encodeURIComponent(current.base.ref)}&state=open`,
      token,
    );
    if (!result.ok || !Array.isArray(result.data)) {
      return { parents, truncated: false, failed: asFailure(result) };
    }
    const parent = (result.data as GithubPR[])[0];
    // No parent: the bottom of the stack. Already seen: PRs based on each
    // other, which would otherwise repeat until the cap.
    if (!parent || seen.has(parent.number)) break;
    // At the cap, the lookup only tells whether a PR is left out.
    if (parents.length >= MAX_STACK_DEPTH - 1) {
      return { parents, truncated: true };
    }
    seen.add(parent.number);
    parents.unshift(parent);
    current = parent;
  }
  return { parents, truncated: false };
}

const CHILD_PAGE = 100;

/**
 * Every open PR stacked on `start`, directly or not. A stack can fork, so
 * this is a tree: breadth first, so a parent always comes before its
 * children, and siblings oldest first. The stack footer `ly submit` writes
 * is also breadth first.
 *
 * At most `limit` are returned; `truncated` means there are more.
 */
export async function walkChildren(
  start: GithubPR,
  token: string,
  base: string,
  limit: number,
  skip: Iterable<number> = [],
): Promise<
  | {
      ok: true;
      children: { pr: GithubPR; parent: number }[];
      truncated: boolean;
    }
  | { ok: false; result: FetchResult }
> {
  const children: { pr: GithubPR; parent: number }[] = [];
  const seen = new Set([start.number, ...skip]);
  let level = [start];
  while (level.length > 0) {
    const parents = level.filter(canHaveChildren);
    const results = await Promise.all(
      parents.map((p) =>
        githubFetch(
          `${base}/pulls?base=${encodeURIComponent(p.head.ref)}&state=open&sort=created&direction=asc&per_page=${CHILD_PAGE}`,
          token,
        ),
      ),
    );
    const next: GithubPR[] = [];
    for (const [i, result] of results.entries()) {
      if (!result.ok || !Array.isArray(result.data)) {
        return { ok: false, result: asFailure(result) };
      }
      for (const pr of result.data as GithubPR[]) {
        if (seen.has(pr.number)) continue;
        if (children.length >= limit) {
          return { ok: true, children, truncated: true };
        }
        seen.add(pr.number);
        children.push({ pr, parent: parents[i].number });
        next.push(pr);
      }
    }
    level = next;
  }
  return { ok: true, children, truncated: false };
}

/**
 * Base branches live in the base repository, so only a head in that same
 * repository can be one. Without this, a fork's PR from its own `main` would
 * claim every PR targeting the real `main` as a child; so would a PR that
 * merges the default branch somewhere else.
 */
function canHaveChildren(pr: GithubPR): boolean {
  const head = pr.head.repo?.full_name;
  const base = pr.base.repo?.full_name;
  return (
    !!head &&
    head.toLowerCase() === base?.toLowerCase() &&
    pr.head.ref !== pr.base.repo?.default_branch
  );
}

/** A 2xx that isn't the expected list is an upstream failure too. */
const asFailure = (result: FetchResult): FetchResult =>
  result.ok ? { ...result, ok: false, status: 502 } : result;
