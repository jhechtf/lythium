import { type Context, Hono } from 'hono';
import {
  githubErrorMessage,
  githubFetch,
  githubFetchAll,
  githubWrite,
  isGithubName,
  upstreamError,
} from './github.ts';
import {
  computeMergeStatus,
  type GithubCheckRun,
  type GithubPRFull,
  type GithubReview,
  mapState,
  reviewersOf,
} from './pr-details.ts';
import {
  bearerToken,
  beforeBodyChecks,
  jsonBody,
  repoParams,
} from './route-params.ts';
import {
  type ParentResolution,
  parentForDetails,
  resolveParent,
} from './stack-parent.ts';
import type {
  BranchDeletion,
  MergeBlocker,
  MergeMethod,
  MergePRErrorCode,
  MergePRRequest,
  MergePRResponse,
} from './types.ts';

/**
 * Merge one PR (LYT-58): the PR sidebar's merge panel. Only the selected PR
 * is merged, never its stack.
 *
 * Blockers come from `computeMergeStatus`, the same policy the PR details
 * route reports, but every input must be complete: a lookup that the details
 * route would degrade (checks, the parent) fails the merge instead of being
 * read as "nothing blocks". GitHub stays the final authority: the merge is
 * pinned to the head sha that was checked, and whatever GitHub refuses is
 * passed back.
 */

const METHODS: readonly MergeMethod[] = ['merge', 'squash', 'rebase'];

const SHA_RE = /^[0-9a-f]{40}$/i;

class BadRequest extends Error {}

export function parseMergeRequest(v: unknown): Required<
  Pick<MergePRRequest, 'method' | 'delete_branch'>
> & {
  sha?: string;
} {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    throw new BadRequest('Body must be a JSON object');
  }
  const { method, delete_branch, sha } = v as Record<string, unknown>;
  if (!METHODS.includes(method as MergeMethod)) {
    throw new BadRequest(`method must be one of ${METHODS.join(', ')}`);
  }
  if (delete_branch !== undefined && typeof delete_branch !== 'boolean') {
    throw new BadRequest('delete_branch must be a boolean');
  }
  if (sha !== undefined && (typeof sha !== 'string' || !SHA_RE.test(sha))) {
    throw new BadRequest('sha must be a 40-character commit sha');
  }
  return {
    method: method as MergeMethod,
    delete_branch: delete_branch ?? false,
    ...(sha !== undefined && { sha: sha.toLowerCase() }),
  };
}

const failure = (
  c: Context,
  status: 409 | 502 | 504,
  code: MergePRErrorCode,
  error: string,
  extra: { blocked_by?: MergeBlocker[]; head_sha?: string } = {},
) => c.json({ error, code, ...extra }, status);

const BLOCKED_MESSAGE: Partial<Record<MergeBlocker['reason'], string>> = {
  blocked_by_parent: 'Merge this stack base-first: the parent PR is not merged',
  parent_unresolved: "The PR's stack parent can't be determined",
  stale_base: 'The parent PR is merged; retarget this PR before merging',
  failing_checks: 'Checks must pass first',
  pending_reviews: 'Reviews are still pending',
  changes_requested: 'Changes were requested',
};

/**
 * A branch name as a GitHub URL path: each `/`-separated segment encoded on
 * its own, so `feat/a b` stays nested. Null for a name git wouldn't allow in
 * a path (empty, `.` or `..` segments), which could otherwise escape the
 * ref namespace.
 */
export function encodeRef(ref: string): string | null {
  const parts = ref.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  return parts.map(encodeURIComponent).join('/');
}

interface GithubMergeResult {
  merged?: boolean;
  sha?: string;
  message?: string;
}

/**
 * Delete the merged PR's head branch, in the head repository (a fork's
 * branch lives in the fork). Only called after GitHub confirmed the merge.
 * Never deletes a default, base or protected branch, or one that moved past
 * the merged head.
 */
async function deleteHeadBranch(
  pr: GithubPRFull,
  token: string,
): Promise<BranchDeletion> {
  const ref = pr.head.ref;
  const headRepo = pr.head.repo;
  const owner = headRepo?.owner?.login;
  const name = headRepo?.name;
  if (!headRepo || !owner || !name) {
    return {
      status: 'skipped',
      repository: null,
      ref,
      reason: 'head_repo_unavailable',
    };
  }
  const repository = `${owner}/${name}`;
  const encoded = encodeRef(ref);
  if (!isGithubName(owner) || !isGithubName(name) || !encoded) {
    return {
      status: 'failed',
      repository,
      ref,
      error: 'The head repository or branch name is not valid',
    };
  }
  const skip = (reason: BranchDeletion['reason']): BranchDeletion => ({
    status: 'skipped',
    repository,
    ref,
    reason,
  });
  if (
    headRepo.default_branch !== undefined &&
    ref === headRepo.default_branch
  ) {
    return skip('default_branch');
  }
  const baseRepo = pr.base.repo;
  const sameRepo =
    !!baseRepo?.owner &&
    baseRepo.owner.login.toLowerCase() === owner.toLowerCase() &&
    baseRepo.name.toLowerCase() === name.toLowerCase();
  if (sameRepo && ref === pr.base.ref) return skip('base_branch');

  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const failed = (status: number, data: unknown): BranchDeletion => ({
    status: 'failed',
    repository,
    ref,
    error:
      githubErrorMessage(data) ??
      (status === 504
        ? 'GitHub did not respond in time'
        : `GitHub answered ${status}`),
  });

  const branch = await githubFetch(`${repoPath}/branches/${encoded}`, token);
  if (!branch.ok) {
    if (branch.status === 404) {
      return { status: 'already_deleted', repository, ref };
    }
    return failed(branch.status, branch.data);
  }
  const info = branch.data as {
    protected?: boolean;
    commit?: { sha?: string };
  } | null;
  if (info?.protected) return skip('protected_branch');
  if (info?.commit?.sha?.toLowerCase() !== pr.head.sha.toLowerCase()) {
    return skip('branch_moved');
  }

  const deleted = await githubWrite(
    'DELETE',
    `${repoPath}/git/refs/heads/${encoded}`,
    token,
  );
  if (deleted.ok) return { status: 'deleted', repository, ref };
  return failed(deleted.status, deleted.data);
}

export const mergeRoutes = new Hono().post(
  '/merge',
  ...beforeBodyChecks(1),
  async (c) => {
    let input: ReturnType<typeof parseMergeRequest>;
    try {
      input = parseMergeRequest(await jsonBody(c));
    } catch (err) {
      if (err instanceof BadRequest) return c.json({ error: err.message }, 400);
      throw err;
    }
    // `beforeBodyChecks` already validated these; this just reads them.
    const auth = bearerToken(c);
    const params = repoParams(c);
    if (auth.error) return auth.error;
    if ('error' in params) return params.error;
    const { token } = auth;
    const { owner, pr_number, base } = params;

    const prResult = await githubFetch(`${base}/pulls/${pr_number}`, token);
    if (!prResult.ok) return upstreamError(c, prResult, pr_number);
    const pr = prResult.data as GithubPRFull;
    if (
      typeof pr?.head?.sha !== 'string' ||
      !SHA_RE.test(pr.head.sha) ||
      typeof pr.base?.ref !== 'string'
    ) {
      return c.json({ error: 'Unexpected GitHub response' }, 502);
    }
    const headSha = pr.head.sha.toLowerCase();

    if (input.sha !== undefined && input.sha !== headSha) {
      return failure(
        c,
        409,
        'stale_head',
        'The pull request has new commits since you looked at it',
        { head_sha: headSha },
      );
    }

    const state = mapState(pr);
    const open = state === 'open' || state === 'draft';
    // Every page, and no degrading: a missing failure or review must not
    // read as "nothing blocks".
    const [reviews, checks, parent] = await Promise.all([
      githubFetchAll<GithubReview>(
        `${base}/pulls/${pr_number}/reviews`,
        token,
        (d) => (Array.isArray(d) ? d : []),
        Number.POSITIVE_INFINITY,
      ),
      open
        ? githubFetchAll<GithubCheckRun>(
            `${base}/commits/${headSha}/check-runs`,
            token,
            (d) => (d as { check_runs?: GithubCheckRun[] }).check_runs ?? [],
            Number.POSITIVE_INFINITY,
          )
        : null,
      open
        ? resolveParent(pr, token, base, owner)
        : ({ kind: 'none' } as ParentResolution),
    ]);
    if (!reviews.ok) return upstreamError(c, reviews.result, pr_number);
    if (checks && !checks.ok) return upstreamError(c, checks.result, pr_number);
    if (parent.kind === 'lookup_failed') {
      return upstreamError(c, parent.result, pr_number);
    }

    const status = computeMergeStatus({
      pr,
      state,
      reviewers: reviewersOf(pr, reviews.items),
      checks: checks?.items ?? [],
      ...parentForDetails(parent),
    });
    if (!status.mergeable) {
      const first = status.blocked_by[0]?.reason;
      return failure(
        c,
        409,
        'blocked',
        (first && BLOCKED_MESSAGE[first]) ??
          'The pull request cannot be merged',
        { blocked_by: status.blocked_by },
      );
    }

    // One write, pinned to the head that was checked. Never retried: a
    // timeout doesn't mean it didn't land.
    const merge = await githubWrite(
      'PUT',
      `${base}/pulls/${pr_number}/merge`,
      token,
      { merge_method: input.method, sha: headSha },
    );
    if (!merge.ok) {
      // 409: the head moved after it was read.
      if (merge.status === 409) {
        return failure(
          c,
          409,
          'stale_head',
          githubErrorMessage(merge.data) ??
            'The pull request has new commits; review them before merging',
          { head_sha: headSha },
        );
      }
      // 405: not mergeable (e.g. required checks, method not allowed);
      // 422: invalid request.
      if (merge.status === 405 || merge.status === 422) {
        return failure(
          c,
          409,
          'rejected',
          githubErrorMessage(merge.data) ?? 'GitHub refused to merge the PR',
        );
      }
      if (merge.status >= 500) {
        return failure(
          c,
          merge.status === 504 ? 504 : 502,
          'outcome_unknown',
          'GitHub did not confirm the merge. The pull request may have been merged: check it before trying again.',
        );
      }
      return upstreamError(c, merge, pr_number);
    }
    const result = merge.data as GithubMergeResult | null;
    if (result?.merged !== true || typeof result.sha !== 'string') {
      return failure(
        c,
        409,
        'rejected',
        result?.message || 'GitHub did not merge the pull request',
      );
    }

    const branch_deletion: BranchDeletion = input.delete_branch
      ? await deleteHeadBranch(pr, token)
      : { status: 'not_requested', repository: null, ref: null };

    return c.json<MergePRResponse>({
      merged: true,
      sha: result.sha,
      method: input.method,
      head_sha: headSha,
      message: result.message ?? null,
      branch_deletion,
    });
  },
);
