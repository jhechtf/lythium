import { Hono } from 'hono';
import { githubFetch, githubGraphQL, upstreamError } from './github.ts';
import {
  computeMergeStatus,
  fetchMergeInputs,
  type GithubPRFull,
  mapReviewers,
  mapState,
  reviewersOf,
} from './pr-details.ts';
import { bearerToken, repoParams, unsupportedSource } from './route-params.ts';
import { parentForDetails } from './stack-parent.ts';
import { MAX_STACK_DEPTH, walkChildren, walkParents } from './stack-walk.ts';
import type {
  OverallCheckState,
  PRReviewer,
  StackReviewState,
  StackSummaryPR,
  StackSummaryResponse,
} from './types.ts';

/**
 * The stack around one PR, without diffs (LYT-54): the review page's stack
 * panel. REST finds the PRs (`stack-walk.ts`); one GraphQL call then reads
 * every PR's review state, check state and line counts, since separate REST
 * reads per PR would pass Cloudflare Workers' subrequest limit on a long
 * stack.
 */

const REVIEWS_BOUND = 100;

const PR_FIELDS = `fragment StackPR on PullRequest {
  additions
  deletions
  latestOpinionatedReviews(first: ${REVIEWS_BOUND}) {
    nodes { state author { login } }
    pageInfo { hasNextPage }
  }
  reviewRequests(first: ${REVIEWS_BOUND}) {
    nodes { requestedReviewer { ... on User { login } } }
    pageInfo { hasNextPage }
  }
  commits(last: 1) {
    nodes { commit { statusCheckRollup { state } } }
  }
}`;

interface StackPRNode {
  additions: number;
  deletions: number;
  latestOpinionatedReviews?: {
    nodes?: ({ state: string; author: { login: string } | null } | null)[];
    pageInfo?: { hasNextPage: boolean };
  } | null;
  reviewRequests?: {
    nodes?: ({ requestedReviewer: { login?: string } | null } | null)[];
    pageInfo?: { hasNextPage: boolean };
  } | null;
  commits?: {
    nodes?: ({
      commit: { statusCheckRollup: { state: string } | null };
    } | null)[];
  } | null;
}

/** One aliased field per PR. Numbers come from GitHub, never from the caller. */
const stackQuery = (
  numbers: number[],
) => `query Stack($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    ${numbers.map((n) => `pr${n}: pullRequest(number: ${n}) { ...StackPR }`).join('\n    ')}
  }
}
${PR_FIELDS}`;

/** Someone asking for changes outweighs a pending review, then an approval. */
export function overallReviewState(reviewers: PRReviewer[]): StackReviewState {
  const has = (state: PRReviewer['state']) =>
    reviewers.some((r) => r.state === state);
  if (has('changes_requested')) return 'changes_requested';
  if (has('in_review')) return 'in_review';
  return has('approved') ? 'approved' : 'none';
}

/**
 * False when GitHub left out a review list (a partial read) or it has more
 * than one page: the aggregate state would then be a guess.
 */
function reviewsComplete(node: StackPRNode): boolean {
  return [node.latestOpinionatedReviews, node.reviewRequests].every(
    (list) => list?.nodes && !list.pageInfo?.hasNextPage,
  );
}

function reviewState(node: StackPRNode): StackReviewState {
  const reviews = (node.latestOpinionatedReviews?.nodes ?? []).flatMap((r) =>
    r ? [{ user: r.author, state: r.state }] : [],
  );
  // Teams and bots have no `login` here, but are still pending reviews.
  const requested = (node.reviewRequests?.nodes ?? []).map(
    (r, i) => r?.requestedReviewer?.login ?? `request:${i}`,
  );
  return overallReviewState(mapReviewers(reviews, requested));
}

/**
 * GitHub's rollup of check runs and commit statuses. `partial` is true when
 * GitHub reported errors next to the data: a missing rollup may then be one
 * the token can't read, not a commit without checks.
 */
function checksState(node: StackPRNode, partial: boolean): OverallCheckState {
  const rollup = node.commits?.nodes?.[0]?.commit?.statusCheckRollup;
  switch (rollup?.state) {
    case 'SUCCESS':
      return 'passed';
    case 'FAILURE':
    case 'ERROR':
      return 'failed';
    case 'PENDING':
    case 'EXPECTED':
      return 'running';
    case undefined:
      return partial ? 'unknown' : 'none';
    default:
      return 'unknown';
  }
}

export const stackSummaryRoutes = new Hono().get('/stack', async (c) => {
  const badSource = unsupportedSource(c, c.req.param('source') ?? '');
  if (badSource) return badSource;
  const auth = bearerToken(c);
  if (auth.error) return auth.error;
  const { token } = auth;
  const params = repoParams(c);
  if ('error' in params) return params.error;
  const { owner, repo, pr_number, base } = params;

  const prResult = await githubFetch(`${base}/pulls/${pr_number}`, token);
  if (!prResult.ok) return upstreamError(c, prResult, pr_number);
  const selected = prResult.data as GithubPRFull;

  // Unlike the diff route, a failed lookup fails the request: "3 of 3" must
  // not mean "3 of the ones we could read".
  const [below, mergeInputs] = await Promise.all([
    walkParents(selected, token, base, owner, {
      // The details and merge routes also never look for a parent here.
      trunk: selected.base.repo?.default_branch,
    }),
    fetchMergeInputs(selected, token, base, owner),
  ]);
  if (below.failed) return upstreamError(c, below.failed, pr_number);
  if (!mergeInputs.ok) return upstreamError(c, mergeInputs.result, pr_number);

  const above = await walkChildren(
    selected,
    token,
    base,
    MAX_STACK_DEPTH - 1 - below.parents.length,
    below.parents.map((p) => p.number),
  );
  if (!above.ok) return upstreamError(c, above.result, pr_number);

  const entries = [
    ...below.parents.map((pr, i) => ({
      pr,
      role: 'base' as const,
      parent: below.parents[i - 1]?.number ?? null,
    })),
    {
      pr: selected,
      role: 'selected' as const,
      parent: below.parents[below.parents.length - 1]?.number ?? null,
    },
    ...above.children.map((child) => ({ ...child, role: 'child' as const })),
  ];

  const meta = await githubGraphQL(
    token,
    stackQuery(entries.map((e) => e.pr.number)),
    { owner, repo },
  );
  if (!meta.ok) return upstreamError(c, meta.result, pr_number);
  const nodes = meta.data.repository as Record<
    string,
    StackPRNode | null
  > | null;

  const stack: StackSummaryPR[] = [];
  for (const { pr, role, parent } of entries) {
    const node = nodes?.[`pr${pr.number}`];
    if (!node || !reviewsComplete(node)) {
      return c.json({ error: 'GitHub API error' }, 502);
    }
    stack.push({
      number: pr.number,
      title: pr.title,
      html_url: pr.html_url,
      state: mapState(pr as GithubPRFull),
      review_state: reviewState(node),
      checks_state: checksState(node, meta.errors.length > 0),
      additions: node.additions,
      deletions: node.deletions,
      head_ref: pr.head.ref,
      base_ref: pr.base.ref,
      role,
      parent,
    });
  }

  const { parentPr, parentBlocker } = parentForDetails(mergeInputs.parent);
  return c.json<StackSummaryResponse>({
    stack,
    position: below.parents.length + 1,
    size: stack.length,
    truncated: below.truncated || above.truncated,
    blocking_parent: parentPr,
    merge: computeMergeStatus({
      pr: selected,
      state: mapState(selected),
      reviewers: reviewersOf(selected, mergeInputs.reviews),
      checks: mergeInputs.checks,
      parentPr,
      parentBlocker,
    }),
  });
});
