import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  buildPRChecks,
  type GithubCheckRunFull,
  type GithubCommitStatus,
} from './checks.ts';
import {
  type FetchResult,
  GITHUB_FULL_MEDIA_TYPE,
  githubFetch,
  upstreamError,
} from './github.ts';
import { inboxRoutes } from './inbox.ts';
import { reviewCommentRoutes } from './pr-comments.ts';
import { contextRoutes } from './pr-context.ts';
import {
  buildPRDetails,
  fetchMergeInputs,
  type GithubCommit,
  type GithubPRFull,
} from './pr-details.ts';
import { mergeRoutes } from './pr-merge.ts';
import { submitReviewRoutes } from './pr-review.ts';
import { reviewGenerateRoutes } from './review-generate.ts';
import { reviewGroupRoutes } from './review-groups.ts';
import { reviewProgressRoutes } from './review-progress.ts';
import { bearerToken, repoParams, unsupportedSource } from './route-params.ts';
import { parentForDetails } from './stack-parent.ts';
import { stackSummaryRoutes } from './stack-summary.ts';
import { type GithubPR, walkParents } from './stack-walk.ts';
import type {
  DiffFile,
  PRChecksResponse,
  PRDetailsResponse,
  StackDiffResponse,
  StackItem,
  StackPR,
} from './types.ts';

interface GithubFile {
  filename: string;
  status: DiffFile['status'];
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
  previous_filename?: string;
}

interface GithubCompare {
  ahead_by: number;
  behind_by: number;
  total_commits: number;
  files?: GithubFile[];
}

function shapePR(pr: GithubPR): StackPR {
  return {
    number: pr.number,
    title: pr.title,
    html_url: pr.html_url,
    head: { ref: pr.head.ref, sha: pr.head.sha, label: pr.head.label },
    base: { ref: pr.base.ref, sha: pr.base.sha, label: pr.base.label },
  };
}

const PAGE_SIZE = 100;
const MAX_PAGES = 10;

/**
 * Like `githubFetchAll`, for endpoints that report `total_count`: fetch page
 * 1, then every remaining page in parallel (same request count, ~2 round
 * trips instead of up to MAX_PAGES). Falls back to paging serially when the
 * response has no count. `truncated` is true when the MAX_PAGES cap left
 * items unfetched, so callers must not treat the list as complete.
 */
async function githubFetchAllCounted<T>(
  path: string,
  token: string,
  pick: (data: unknown) => T[],
  count: (data: unknown) => number | undefined,
): Promise<
  | { ok: true; items: T[]; truncated: boolean }
  | { ok: false; result: FetchResult }
> {
  const sep = path.includes('?') ? '&' : '?';
  const pageUrl = (page: number) =>
    `${path}${sep}per_page=${PAGE_SIZE}&page=${page}`;

  const first = await githubFetch(pageUrl(1), token);
  if (!first.ok) return { ok: false, result: first };
  const items = pick(first.data);
  const total = count(first.data);

  if (typeof total !== 'number') {
    if (items.length < PAGE_SIZE) return { ok: true, items, truncated: false };
    // No count: continue serially from page 2.
    let lastFull = true;
    for (let page = 2; page <= MAX_PAGES; page++) {
      const result = await githubFetch(pageUrl(page), token);
      if (!result.ok) return { ok: false, result };
      const batch = pick(result.data);
      items.push(...batch);
      lastFull = batch.length === PAGE_SIZE;
      if (!lastFull) break;
    }
    // A full last page at the cap means there may be more.
    return { ok: true, items, truncated: lastFull };
  }

  const needed = Math.ceil(total / PAGE_SIZE);
  const pages = Math.min(needed, MAX_PAGES);
  const rest = await Promise.all(
    Array.from({ length: Math.max(pages - 1, 0) }, (_, i) =>
      githubFetch(pageUrl(i + 2), token),
    ),
  );
  for (const result of rest) {
    if (!result.ok) return { ok: false, result };
    items.push(...pick(result.data));
  }
  return { ok: true, items, truncated: needed > MAX_PAGES };
}

export const app = new Hono()
  .use('*', cors({ origin: '*', exposeHeaders: ['Retry-After'] }))
  .get('/repos/:source/:owner/:repo/pr/:pr_number/diff', async (c) => {
    const badSource = unsupportedSource(c, c.req.param('source'));
    if (badSource) return badSource;
    const auth = bearerToken(c);
    if (auth.error) return auth.error;
    const { token } = auth;

    const params = repoParams(c);
    if ('error' in params) return params.error;
    const { owner, pr_number, base } = params;

    // Fetch the starting PR
    const startResult = await githubFetch(`${base}/pulls/${pr_number}`, token);
    if (!startResult.ok) return upstreamError(c, startResult, pr_number);

    // Walk UP the stack. A failed lookup reads as the bottom of the stack: the
    // diffs found so far are still worth showing.
    const start = startResult.data as GithubPR;
    const { parents } = await walkParents(start, token, base, owner);
    const prs = [...parents, start]; // bottom-to-top

    // Fetch diff for each PR in the stack
    const stack: StackItem[] = [];
    for (const pr of prs) {
      const compareResult = await githubFetch(
        `${base}/compare/${pr.base.sha}...${pr.head.sha}`,
        token,
      );

      if (!compareResult.ok) {
        stack.push({
          pr: shapePR(pr),
          diff: {
            stats: { ahead_by: 0, behind_by: 0, total_commits: 0 },
            files: [],
          },
        });
        continue;
      }

      const cmp = compareResult.data as GithubCompare;
      stack.push({
        pr: shapePR(pr),
        diff: {
          stats: {
            ahead_by: cmp.ahead_by,
            behind_by: cmp.behind_by,
            total_commits: cmp.total_commits,
          },
          files: (cmp.files ?? []).map((f) => ({
            filename: f.filename,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions,
            changes: f.changes,
            patch: f.patch,
            previous_filename: f.previous_filename,
          })),
        },
      });
    }

    return c.json<StackDiffResponse>({ stack });
  })
  .get('/repos/:source/:owner/:repo/pr/:pr_number', async (c) => {
    const badSource = unsupportedSource(c, c.req.param('source'));
    if (badSource) return badSource;
    const auth = bearerToken(c);
    if (auth.error) return auth.error;
    const { token } = auth;
    const params = repoParams(c);
    if ('error' in params) return params.error;
    const { owner, pr_number, base } = params;

    const prResult = await githubFetch(
      `${base}/pulls/${pr_number}`,
      token,
      undefined,
      GITHUB_FULL_MEDIA_TYPE,
    );
    if (!prResult.ok) return upstreamError(c, prResult, pr_number);
    const pr = prResult.data as GithubPRFull;

    const [inputs, commitResult] = await Promise.all([
      fetchMergeInputs(pr, token, base, owner),
      // `commits` is capped at 250; page size 1 on the last page = newest.
      githubFetch(
        `${base}/pulls/${pr_number}/commits?per_page=1&page=${Math.min(Math.max(pr.commits ?? 1, 1), 250)}`,
        token,
      ),
    ]);

    if (!inputs.ok) return upstreamError(c, inputs.result, pr_number);
    if (!commitResult.ok) return upstreamError(c, commitResult, pr_number);

    const { parentPr, parentBlocker } = parentForDetails(inputs.parent);

    return c.json<PRDetailsResponse>(
      buildPRDetails({
        pr,
        reviews: inputs.reviews,
        latestCommit: (commitResult.data as GithubCommit[])[0],
        checks: inputs.checks,
        parentPr,
        parentBlocker,
      }),
    );
  })
  .get('/repos/:source/:owner/:repo/pr/:pr_number/checks', async (c) => {
    const badSource = unsupportedSource(c, c.req.param('source'));
    if (badSource) return badSource;
    const auth = bearerToken(c);
    if (auth.error) return auth.error;
    const { token } = auth;
    const params = repoParams(c);
    if ('error' in params) return params.error;
    const { pr_number, base } = params;

    const prResult = await githubFetch(`${base}/pulls/${pr_number}`, token);
    if (!prResult.ok) return upstreamError(c, prResult, pr_number);
    const headSha = (prResult.data as { head?: { sha?: unknown } } | null)?.head
      ?.sha;
    if (typeof headSha !== 'string' || !/^[0-9a-f]{40}$/i.test(headSha)) {
      return c.json({ error: 'Unexpected GitHub response' }, 502);
    }

    const totalCount = (d: unknown) =>
      (d as { total_count?: number } | null)?.total_count;
    const [runsResult, statusesResult] = await Promise.all([
      githubFetchAllCounted<GithubCheckRunFull>(
        `${base}/commits/${headSha}/check-runs`,
        token,
        (d) => (d as { check_runs?: GithubCheckRunFull[] }).check_runs ?? [],
        totalCount,
      ),
      // Legacy commit statuses are a supplement: tokens often lack the
      // permission, so a failure here must not fail the request.
      githubFetchAllCounted<GithubCommitStatus>(
        `${base}/commits/${headSha}/status`,
        token,
        (d) => (d as { statuses?: GithubCommitStatus[] }).statuses ?? [],
        totalCount,
      ).catch(() => null),
    ]);

    if (!runsResult.ok) return upstreamError(c, runsResult.result, pr_number);

    return c.json<PRChecksResponse>(
      buildPRChecks({
        headSha,
        checkRuns: runsResult.items,
        statuses: statusesResult?.ok ? statusesResult.items : [],
        truncated:
          runsResult.truncated ||
          (statusesResult?.ok === true && statusesResult.truncated),
      }),
    );
  })
  .route('/', inboxRoutes)
  .route('/repos/:source/:owner/:repo/pr/:pr_number', stackSummaryRoutes)
  .route('/repos/:source/:owner/:repo/pr/:pr_number', submitReviewRoutes)
  .route('/repos/:source/:owner/:repo/pr/:pr_number', reviewCommentRoutes)
  .route('/repos/:source/:owner/:repo/pr/:pr_number', mergeRoutes)
  // The merge endpoint as specified (LYT-58): GitHub without a source segment.
  .route('/repos/:owner/:repo/pr/:pr_number', mergeRoutes)
  .route('/repos/:source/:owner/:repo/pr/:pr_number', reviewGenerateRoutes)
  .route('/repos/:source/:owner/:repo/pr/:pr_number', reviewGroupRoutes)
  .route('/repos/:source/:owner/:repo/pr/:pr_number', reviewProgressRoutes)
  .route('/repos/:source/:owner/:repo/pr/:pr_number', contextRoutes);

export type AppType = typeof app;
