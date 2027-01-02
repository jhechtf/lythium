import { type Context, Hono } from 'hono';
import {
  GITHUB_TIMEOUT_MS,
  type GraphQLError,
  githubGraphQL,
  upstreamError,
} from './github.ts';
import { MAX_REVIEW_BODY } from './pr-review.ts';
import {
  bearerToken,
  beforeBodyChecks,
  jsonBody,
  repoParams,
  routeSource,
  unsupportedSource,
} from './route-params.ts';
import type {
  CreateReviewCommentRequest,
  CreateReviewCommentResponse,
  DiffSide,
  PendingReview,
  ReplyReviewCommentResponse,
  ReviewComment,
  ReviewCommentErrorCode,
  ReviewCommentsResponse,
  ReviewThread,
  UpdateReviewCommentResponse,
} from './types.ts';

/**
 * Inline review comments (LYT-56): list a PR's review threads, start a
 * thread, reply, and edit or delete the caller's own comments.
 *
 * New comments and replies go into the caller's pending (draft) review, which
 * only they can see; Finish Review (`POST …/reviews`, LYT-57) publishes them
 * all at once. Nothing here publishes a comment immediately.
 *
 * GitHub's REST API can't add a comment to an existing pending review (and
 * its comment and reply endpoints publish at once), so this uses GraphQL:
 * `addPullRequestReview` (no event → pending) once per review, then
 * `addPullRequestReviewThread` / `addPullRequestReviewThreadReply` with that
 * review's id. Ids are GitHub node ids. Every id in a request is looked up
 * with the caller's token and must belong to the requested PR.
 */

const SIDES: readonly DiffSide[] = ['LEFT', 'RIGHT'];
const SHA_RE = /^[0-9a-f]{40}$/i;
// GitHub node ids (`PRRC_kwDO…`, legacy base64). Anything else can't name a
// comment, so it is "not found" without a GitHub call.
const NODE_ID_RE = /^[A-Za-z0-9_=+/-]{1,128}$/;
const MAX_PATH = 1024;
const MAX_LINE = 10_000_000;

/** Thread pages read for the list (× 100 threads). */
export const MAX_THREAD_PAGES = 30;
/** Extra comment pages read per thread with more than 100 comments. */
export const MAX_COMMENT_PAGES = 10;

class BadRequest extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function parseBody(v: unknown): string {
  if (typeof v !== 'string' || v.trim() === '') {
    throw new BadRequest('body must be a non-empty string');
  }
  if (v.length > MAX_REVIEW_BODY) {
    throw new BadRequest(`body must be at most ${MAX_REVIEW_BODY} characters`);
  }
  return v;
}

const isLine = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_LINE;

export function parseCreateComment(v: unknown): CreateReviewCommentRequest {
  if (!isObject(v)) throw new BadRequest('Body must be a JSON object');
  const { path, line, side, startLine, startSide, body, commitId } = v;
  if (typeof path !== 'string' || path === '' || path.length > MAX_PATH) {
    throw new BadRequest(
      `path must be a non-empty string of at most ${MAX_PATH} characters`,
    );
  }
  if (!isLine(line)) throw new BadRequest('line must be a positive integer');
  if (side !== undefined && !SIDES.includes(side as DiffSide)) {
    throw new BadRequest('side must be LEFT or RIGHT');
  }
  if (startLine !== undefined && !isLine(startLine)) {
    throw new BadRequest('startLine must be a positive integer');
  }
  if (startSide !== undefined) {
    if (!SIDES.includes(startSide as DiffSide)) {
      throw new BadRequest('startSide must be LEFT or RIGHT');
    }
    if (startLine === undefined) {
      throw new BadRequest('startSide needs startLine');
    }
  }
  const end = (side as DiffSide | undefined) ?? 'RIGHT';
  const start = (startSide as DiffSide | undefined) ?? end;
  let range: { startLine: number; startSide: DiffSide } | null = null;
  if (startLine !== undefined) {
    if (start === end) {
      if (startLine > line) {
        throw new BadRequest('startLine must not be after line');
      }
      // A one-line range is a single-line comment.
      if (startLine < line) range = { startLine, startSide: start };
    } else if (start === 'RIGHT') {
      // A range runs from the base side to the head side, never back.
      throw new BadRequest('A range can start on LEFT and end on RIGHT only');
    } else {
      range = { startLine, startSide: start };
    }
  }
  if (
    commitId !== undefined &&
    (typeof commitId !== 'string' || !SHA_RE.test(commitId))
  ) {
    throw new BadRequest('commitId must be a 40-character commit sha');
  }
  return {
    path,
    line,
    side: end,
    ...(range ?? {}),
    body: parseBody(body),
    ...(commitId !== undefined && { commitId: commitId.toLowerCase() }),
  };
}

export function parseCommentBody(v: unknown): { body: string } {
  if (!isObject(v)) throw new BadRequest('Body must be a JSON object');
  return { body: parseBody(v.body) };
}

// ---------------------------------------------------------------------------
// GraphQL documents (checked against GitHub's public schema)
// ---------------------------------------------------------------------------

const COMMENT_FIELDS = `
fragment CommentFields on PullRequestReviewComment {
  id
  body
  bodyHTML
  createdAt
  updatedAt
  lastEditedAt
  state
  url
  viewerDidAuthor
  viewerCanUpdate
  viewerCanDelete
  author {
    login
    avatarUrl
    ... on User { databaseId }
    ... on Bot { databaseId }
  }
  replyTo { id }
  pullRequestReview { id }
}`;

const THREAD_FIELDS = `
fragment ThreadFields on PullRequestReviewThread {
  id
  path
  line
  startLine
  originalLine
  originalStartLine
  diffSide
  startDiffSide
  subjectType
  isOutdated
  isResolved
  viewerCanReply
}`;

// The thread's hunk, read once from its root comment rather than repeated on
// every reply.
const THREAD_ROOT = `root: comments(first: 1) { nodes { diffHunk } }`;

// Pending reviews are visible only to their author, and GitHub allows one
// per user per PR; `viewerDidAuthor` is checked anyway.
const PENDING_FIELDS = `
fragment PendingFields on PullRequest {
  id
  headRefOid
  reviews(states: [PENDING], first: 10) {
    nodes {
      id
      viewerDidAuthor
      commit { oid }
      comments { totalCount }
    }
  }
}`;

export const LIST_QUERY = `
query ReviewThreads($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      ...PendingFields
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          ...ThreadFields
          ${THREAD_ROOT}
          comments(first: 100) {
            pageInfo { hasNextPage endCursor }
            nodes { ...CommentFields }
          }
        }
      }
    }
  }
}
${PENDING_FIELDS}
${THREAD_FIELDS}
${COMMENT_FIELDS}`;

export const THREAD_COMMENTS_QUERY = `
query ThreadComments($id: ID!, $after: String) {
  node(id: $id) {
    ... on PullRequestReviewThread {
      comments(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { ...CommentFields }
      }
    }
  }
}
${COMMENT_FIELDS}`;

/** The PR (head, caller's pending review) plus, optionally, a node to check. */
export const PR_QUERY = `
query ReviewTarget($owner: String!, $name: String!, $number: Int!, $node: ID!, $withNode: Boolean!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) { ...PendingFields }
  }
  node(id: $node) @include(if: $withNode) {
    ... on PullRequestReviewThread { id pullRequest { id } }
    ... on PullRequestReviewComment { id viewerDidAuthor pullRequest { id } }
  }
}
${PENDING_FIELDS}`;

export const START_REVIEW_MUTATION = `
mutation StartReview($pr: ID!, $commit: GitObjectID!) {
  addPullRequestReview(input: { pullRequestId: $pr, commitOID: $commit }) {
    pullRequestReview { id state commit { oid } }
  }
}`;

export const ADD_THREAD_MUTATION = `
mutation AddThread($input: AddPullRequestReviewThreadInput!) {
  addPullRequestReviewThread(input: $input) {
    thread {
      ...ThreadFields
      ${THREAD_ROOT}
      comments(first: 1) { nodes { ...CommentFields } }
    }
  }
}
${THREAD_FIELDS}
${COMMENT_FIELDS}`;

export const ADD_REPLY_MUTATION = `
mutation AddReply($input: AddPullRequestReviewThreadReplyInput!) {
  addPullRequestReviewThreadReply(input: $input) {
    comment { ...CommentFields }
  }
}
${COMMENT_FIELDS}`;

export const UPDATE_COMMENT_MUTATION = `
mutation UpdateComment($id: ID!, $body: String!) {
  updatePullRequestReviewComment(input: { pullRequestReviewCommentId: $id, body: $body }) {
    pullRequestReviewComment { ...CommentFields }
  }
}
${COMMENT_FIELDS}`;

export const DELETE_COMMENT_MUTATION = `
mutation DeleteComment($id: ID!) {
  deletePullRequestReviewComment(input: { id: $id }) {
    pullRequestReview { id state body comments { totalCount } }
  }
}`;

export const DELETE_REVIEW_MUTATION = `
mutation DeleteReview($id: ID!) {
  deletePullRequestReview(input: { pullRequestReviewId: $id }) {
    pullRequestReview { id }
  }
}`;

// ---------------------------------------------------------------------------
// GitHub shapes → API shapes
// ---------------------------------------------------------------------------

interface GqlComment {
  id: string;
  body: string;
  bodyHTML: string;
  createdAt: string;
  updatedAt: string;
  lastEditedAt: string | null;
  state: string;
  url: string | null;
  viewerDidAuthor: boolean;
  viewerCanUpdate: boolean;
  viewerCanDelete: boolean;
  author: {
    login: string;
    avatarUrl?: string | null;
    databaseId?: number | null;
  } | null;
  replyTo: { id: string } | null;
  pullRequestReview: { id: string } | null;
}

interface GqlCommentPage {
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: (GqlComment | null)[];
}

interface GqlThread {
  id: string;
  path: string;
  line: number | null;
  startLine: number | null;
  originalLine: number | null;
  originalStartLine: number | null;
  diffSide: DiffSide;
  startDiffSide: DiffSide | null;
  subjectType: 'LINE' | 'FILE';
  isOutdated: boolean;
  isResolved: boolean;
  viewerCanReply: boolean;
  root?: { nodes: ({ diffHunk: string | null } | null)[] } | null;
  comments: GqlCommentPage;
}

interface GqlPendingReview {
  id: string;
  viewerDidAuthor: boolean;
  commit: { oid: string } | null;
  comments?: { totalCount: number } | null;
}

interface GqlPR {
  id: string;
  headRefOid: string;
  reviews: { nodes: (GqlPendingReview | null)[] } | null;
}

export function toComment(c: GqlComment): ReviewComment {
  return {
    id: c.id,
    author: c.author
      ? {
          login: c.author.login,
          id:
            typeof c.author.databaseId === 'number'
              ? c.author.databaseId
              : null,
          avatarUrl: c.author.avatarUrl ?? null,
        }
      : null,
    body: c.body,
    bodyHtml: c.bodyHTML,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    lastEditedAt: c.lastEditedAt ?? null,
    pending: c.state === 'PENDING',
    reviewId: c.pullRequestReview?.id ?? null,
    replyToId: c.replyTo?.id ?? null,
    htmlUrl: c.url ?? null,
    viewerDidAuthor: c.viewerDidAuthor,
    viewerCanUpdate: c.viewerCanUpdate,
    viewerCanDelete: c.viewerCanDelete,
  };
}

export function toThread(t: GqlThread, comments: GqlComment[]): ReviewThread {
  const root = comments[0];
  return {
    id: t.id,
    path: t.path,
    side: t.diffSide,
    line: t.line ?? null,
    startSide: t.startLine == null ? null : (t.startDiffSide ?? t.diffSide),
    startLine: t.startLine ?? null,
    originalLine: t.originalLine ?? null,
    originalStartLine: t.originalStartLine ?? null,
    subjectType: t.subjectType,
    isOutdated: t.isOutdated,
    isResolved: t.isResolved,
    viewerCanReply: t.viewerCanReply,
    diffHunk: t.root?.nodes[0]?.diffHunk ?? null,
    pending: root?.state === 'PENDING',
    comments: comments.map(toComment),
  };
}

const nodesOf = <T>(nodes: (T | null)[] | null | undefined): T[] =>
  (nodes ?? []).filter((n): n is T => n !== null);

function pendingOf(pr: GqlPR): GqlPendingReview | null {
  return nodesOf(pr.reviews?.nodes).find((r) => r.viewerDidAuthor) ?? null;
}

const toPending = (r: GqlPendingReview): PendingReview => ({
  id: r.id,
  commitId: r.commit?.oid?.toLowerCase() ?? null,
  commentCount: r.comments?.totalCount ?? 0,
});

/** Group threads by file (sorted by path), then by line. */
export function groupThreads(
  threads: ReviewThread[],
): ReviewCommentsResponse['files'] {
  const byPath = new Map<string, ReviewThread[]>();
  for (const t of threads) {
    const list = byPath.get(t.path);
    if (list) list.push(t);
    else byPath.set(t.path, [t]);
  }
  const lineOf = (t: ReviewThread) => t.line ?? t.originalLine ?? 0;
  const startOf = (t: ReviewThread) =>
    t.startLine ?? t.originalStartLine ?? lineOf(t);
  return [...byPath.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, list]) => ({
      path,
      threads: list.sort(
        (a, b) =>
          lineOf(a) - lineOf(b) ||
          startOf(a) - startOf(b) ||
          // Base side first, as in a split diff.
          (a.side === b.side ? 0 : a.side === 'LEFT' ? -1 : 1) ||
          (a.comments[0]?.createdAt ?? '').localeCompare(
            b.comments[0]?.createdAt ?? '',
          ),
      ),
    }));
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

const failure = (
  c: Context,
  status: 403 | 404 | 409 | 422,
  code: ReviewCommentErrorCode,
  error: string,
  extra: Record<string, unknown> = {},
) => c.json({ error, code, ...extra }, status);

const gqlMessage = (errors: GraphQLError[]) =>
  errors
    .map((e) => e.message)
    .filter((m): m is string => !!m)
    .join('; ') || null;

/**
 * A GraphQL read that came back without the PR: GitHub's `NOT_FOUND` → 404
 * (as the REST routes answer for a PR the caller can't see), `FORBIDDEN` →
 * 403, anything else → 502.
 */
function readFailure(c: Context, errors: GraphQLError[], prNumber: string) {
  const status = errors.some((e) => e.type === 'FORBIDDEN')
    ? 403
    : errors.some((e) => e.type === 'NOT_FOUND') || errors.length === 0
      ? 404
      : 502;
  return upstreamError(c, { status, headers: new Headers() }, prNumber);
}

/**
 * A mutation whose payload is null: GitHub refused it. `NOT_FOUND` (deleted
 * meanwhile) → 404, `FORBIDDEN` → 403, anything else → 422 with GitHub's
 * reason (e.g. a line outside the diff).
 */
function writeFailure(c: Context, errors: GraphQLError[], what: string) {
  if (errors.some((e) => e.type === 'NOT_FOUND')) {
    return failure(c, 404, 'not_found', `${what} not found`);
  }
  if (errors.some((e) => e.type === 'FORBIDDEN')) {
    return c.json({ error: 'GitHub denied access to this resource' }, 403);
  }
  return failure(
    c,
    422,
    'rejected',
    gqlMessage(errors) ?? 'GitHub rejected the change',
  );
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

interface Target {
  token: string;
  owner: string;
  repo: string;
  prNumber: string;
}

/** Source, token and params; a ready response on failure. */
function target(c: Context): Target | { error: Response } {
  const badSource = unsupportedSource(c, routeSource(c));
  if (badSource) return { error: badSource };
  const auth = bearerToken(c);
  if (auth.error) return { error: auth.error };
  const params = repoParams(c);
  if ('error' in params) return { error: params.error as Response };
  return {
    token: auth.token,
    owner: params.owner,
    repo: params.repo,
    prNumber: params.pr_number,
  };
}

async function readBody<T>(
  c: Context,
  parse: (v: unknown) => T,
): Promise<T | { error: Response }> {
  try {
    return parse(await jsonBody(c));
  } catch (err) {
    if (err instanceof BadRequest) {
      return { error: c.json({ error: err.message }, 400) };
    }
    throw err;
  }
}

const gql = (t: Target, query: string, variables: Record<string, unknown>) =>
  githubGraphQL(t.token, query, variables, GITHUB_TIMEOUT_MS);

interface NodeRef {
  id?: string;
  viewerDidAuthor?: boolean;
  pullRequest?: { id: string } | null;
}

/**
 * Read the PR (head, the caller's pending review) and, with `nodeId`, the
 * thread or comment named in the request. The node only counts when it is on
 * this PR: an id from another PR, or someone else's pending comment (GitHub
 * hides it), is "not found".
 */
async function lookup(
  c: Context,
  t: Target,
  nodeId?: string,
): Promise<{ pr: GqlPR; node: NodeRef | null } | { error: Response }> {
  const res = await gql(t, PR_QUERY, {
    owner: t.owner,
    name: t.repo,
    number: Number(t.prNumber),
    node: nodeId ?? '',
    withNode: nodeId !== undefined,
  });
  if (!res.ok) return { error: upstreamError(c, res.result, t.prNumber) };
  const repository = res.data.repository as {
    pullRequest: GqlPR | null;
  } | null;
  const pr = repository?.pullRequest;
  if (!pr?.id || typeof pr.headRefOid !== 'string') {
    return { error: readFailure(c, res.errors, t.prNumber) };
  }
  const node = (res.data.node ?? null) as NodeRef | null;
  return {
    pr,
    node: node?.id && node.pullRequest?.id === pr.id ? node : null,
  };
}

/**
 * The caller's pending review, starting one on `headSha` if they have none.
 * `created` says whether this call started it (so a failed first comment can
 * remove it again).
 */
async function ensurePending(
  c: Context,
  t: Target,
  pr: GqlPR,
): Promise<
  { review: GqlPendingReview; created: boolean } | { error: Response }
> {
  const existing = pendingOf(pr);
  if (existing) return { review: existing, created: false };
  const res = await gql(t, START_REVIEW_MUTATION, {
    pr: pr.id,
    commit: pr.headRefOid,
  });
  if (!res.ok) return { error: upstreamError(c, res.result, t.prNumber) };
  const review = (
    res.data.addPullRequestReview as {
      pullRequestReview: {
        id: string;
        state: string;
        commit: { oid: string } | null;
      } | null;
    } | null
  )?.pullRequestReview;
  if (review?.id && review.state === 'PENDING') {
    return {
      review: {
        id: review.id,
        viewerDidAuthor: true,
        commit: review.commit,
        comments: { totalCount: 0 },
      },
      created: true,
    };
  }
  // GitHub allows one pending review per user: a concurrent request may have
  // just started it. Use that one.
  const again = await lookup(c, t);
  if ('error' in again) return again;
  const raced = pendingOf(again.pr);
  if (raced) return { review: raced, created: false };
  return { error: writeFailure(c, res.errors, 'Pull request') };
}

/** Best effort: remove a pending review this request started but couldn't use. */
async function discardReview(t: Target, reviewId: string) {
  await gql(t, DELETE_REVIEW_MUTATION, { id: reviewId });
}

async function readAllComments(
  t: Target,
  threadId: string,
  first: GqlCommentPage,
): Promise<
  | { ok: true; comments: GqlComment[]; truncated: boolean }
  | {
      ok: false;
      result: Parameters<typeof upstreamError>[1];
    }
> {
  const comments = nodesOf(first.nodes);
  let page = first.pageInfo;
  for (let i = 0; page.hasNextPage; i++) {
    if (i >= MAX_COMMENT_PAGES) return { ok: true, comments, truncated: true };
    const res = await gql(t, THREAD_COMMENTS_QUERY, {
      id: threadId,
      after: page.endCursor,
    });
    if (!res.ok) return { ok: false, result: res.result };
    const next = (res.data.node as { comments?: GqlCommentPage } | null)
      ?.comments;
    if (!next) return { ok: true, comments, truncated: true };
    comments.push(...nodesOf(next.nodes));
    page = next.pageInfo;
  }
  return { ok: true, comments, truncated: false };
}

export const reviewCommentRoutes = new Hono()
  .get('/review-comments', async (c) => {
    const t = target(c);
    if ('error' in t) return t.error;

    const threads: ReviewThread[] = [];
    let truncated = false;
    let pr: GqlPR | null = null;
    let after: string | null = null;
    for (let page = 0; ; page++) {
      if (page >= MAX_THREAD_PAGES) {
        truncated = true;
        break;
      }
      const res = await gql(t, LIST_QUERY, {
        owner: t.owner,
        name: t.repo,
        number: Number(t.prNumber),
        after,
      });
      if (!res.ok) return upstreamError(c, res.result, t.prNumber);
      const found = (
        res.data.repository as {
          pullRequest:
            | (GqlPR & {
                reviewThreads: {
                  pageInfo: { hasNextPage: boolean; endCursor: string | null };
                  nodes: (GqlThread | null)[];
                };
              })
            | null;
        } | null
      )?.pullRequest;
      if (!found?.reviewThreads) return readFailure(c, res.errors, t.prNumber);
      // A partial read (errors next to data) would silently drop threads.
      if (res.errors.length > 0) truncated = true;
      pr ??= found;
      const pageThreads = nodesOf(found.reviewThreads.nodes);
      const pageComments = await Promise.all(
        pageThreads.map((thread) =>
          readAllComments(t, thread.id, thread.comments),
        ),
      );
      for (const [i, all] of pageComments.entries()) {
        if (!all.ok) return upstreamError(c, all.result, t.prNumber);
        if (all.truncated) truncated = true;
        threads.push(toThread(pageThreads[i], all.comments));
      }
      const info = found.reviewThreads.pageInfo;
      if (!info.hasNextPage) break;
      after = info.endCursor;
    }
    if (!pr) return readFailure(c, [], t.prNumber);

    const pending = pendingOf(pr);
    return c.json<ReviewCommentsResponse>({
      headSha: pr.headRefOid.toLowerCase(),
      files: groupThreads(threads),
      pendingReview: pending ? toPending(pending) : null,
      truncated,
    });
  })
  .post('/review-comments', ...beforeBodyChecks(1), async (c) => {
    const input = await readBody(c, parseCreateComment);
    if ('error' in input) return input.error;
    const t = target(c);
    if ('error' in t) return t.error;

    const found = await lookup(c, t);
    if ('error' in found) return found.error;
    const { pr } = found;
    const headSha = pr.headRefOid.toLowerCase();
    if (input.commitId !== undefined && input.commitId !== headSha) {
      return failure(
        c,
        409,
        'stale_head',
        'The pull request has new commits since you reviewed it',
        { headSha },
      );
    }
    // A pending review stays on the commit it was started on, and a new
    // thread's lines are read against that commit. Lines the reviewer picked
    // on the current head could land on the wrong code, so finish the older
    // review first (Finish Review publishes it as a comment, LYT-57).
    const existing = pendingOf(pr);
    const existingCommit = existing?.commit?.oid?.toLowerCase() ?? null;
    if (existing && existingCommit !== headSha) {
      return failure(
        c,
        409,
        'stale_head',
        'Your pending review was started before the latest commits. Finish it, then comment on the new commits.',
        { headSha, pendingCommitId: existingCommit },
      );
    }

    const pending = await ensurePending(c, t, pr);
    if ('error' in pending) return pending.error;

    const res = await gql(t, ADD_THREAD_MUTATION, {
      input: {
        pullRequestReviewId: pending.review.id,
        path: input.path,
        line: input.line,
        side: input.side,
        ...(input.startLine !== undefined && {
          startLine: input.startLine,
          startSide: input.startSide,
        }),
        body: input.body,
      },
    });
    const thread = res.ok
      ? (
          res.data.addPullRequestReviewThread as {
            thread:
              | (Omit<GqlThread, 'comments'> & {
                  comments: { nodes: (GqlComment | null)[] };
                })
              | null;
          } | null
        )?.thread
      : null;
    if (!thread) {
      if (pending.created) await discardReview(t, pending.review.id);
      return res.ok
        ? writeFailure(c, res.errors, 'Pull request')
        : upstreamError(c, res.result, t.prNumber);
    }
    const comments = nodesOf(thread.comments.nodes);
    return c.json<CreateReviewCommentResponse>(
      {
        thread: toThread(
          {
            ...thread,
            comments: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: comments,
            },
          },
          comments,
        ),
        pendingReview: {
          ...toPending(pending.review),
          commentCount: (pending.review.comments?.totalCount ?? 0) + 1,
        },
      },
      201,
    );
  })
  .post(
    '/review-threads/:thread_id/replies',
    ...beforeBodyChecks(1),
    async (c) => {
      const input = await readBody(c, parseCommentBody);
      if ('error' in input) return input.error;
      const t = target(c);
      if ('error' in t) return t.error;
      const threadId = c.req.param('thread_id');
      if (!NODE_ID_RE.test(threadId)) {
        return failure(c, 404, 'not_found', 'Thread not found');
      }

      const found = await lookup(c, t, threadId);
      if ('error' in found) return found.error;
      // Only a thread answers to `... on PullRequestReviewThread` without
      // `viewerDidAuthor`; a comment id here is not a thread.
      if (!found.node || found.node.viewerDidAuthor !== undefined) {
        return failure(c, 404, 'not_found', 'Thread not found');
      }

      // Replies don't pick lines, so a pending review on an older commit is
      // fine for them; Finish Review decides how it can be published.
      const pending = await ensurePending(c, t, found.pr);
      if ('error' in pending) return pending.error;

      const res = await gql(t, ADD_REPLY_MUTATION, {
        input: {
          pullRequestReviewThreadId: threadId,
          pullRequestReviewId: pending.review.id,
          body: input.body,
        },
      });
      const comment = res.ok
        ? (
            res.data.addPullRequestReviewThreadReply as {
              comment: GqlComment | null;
            } | null
          )?.comment
        : null;
      if (!comment) {
        if (pending.created) await discardReview(t, pending.review.id);
        return res.ok
          ? writeFailure(c, res.errors, 'Thread')
          : upstreamError(c, res.result, t.prNumber);
      }
      return c.json<ReplyReviewCommentResponse>(
        {
          threadId,
          comment: toComment(comment),
          pendingReview: {
            ...toPending(pending.review),
            commentCount: (pending.review.comments?.totalCount ?? 0) + 1,
          },
        },
        201,
      );
    },
  )
  .patch('/review-comments/:comment_id', ...beforeBodyChecks(1), async (c) => {
    const input = await readBody(c, parseCommentBody);
    if ('error' in input) return input.error;
    const t = target(c);
    if ('error' in t) return t.error;
    const own = await ownComment(c, t, c.req.param('comment_id'));
    if ('error' in own) return own.error;

    const res = await gql(t, UPDATE_COMMENT_MUTATION, {
      id: own.id,
      body: input.body,
    });
    if (!res.ok) return upstreamError(c, res.result, t.prNumber);
    const comment = (
      res.data.updatePullRequestReviewComment as {
        pullRequestReviewComment: GqlComment | null;
      } | null
    )?.pullRequestReviewComment;
    if (!comment) return writeFailure(c, res.errors, 'Comment');
    return c.json<UpdateReviewCommentResponse>({
      comment: toComment(comment),
    });
  })
  .delete('/review-comments/:comment_id', async (c) => {
    const t = target(c);
    if ('error' in t) return t.error;
    const own = await ownComment(c, t, c.req.param('comment_id'));
    if ('error' in own) return own.error;

    const res = await gql(t, DELETE_COMMENT_MUTATION, { id: own.id });
    if (!res.ok) return upstreamError(c, res.result, t.prNumber);
    const payload = res.data.deletePullRequestReviewComment as {
      pullRequestReview: {
        id: string;
        state: string;
        body: string | null;
        comments: { totalCount: number } | null;
      } | null;
    } | null;
    if (!payload) return writeFailure(c, res.errors, 'Comment');
    // Deleting the last comment of a pending review leaves an empty draft,
    // which Finish Review would then try to submit (and GitHub refuse). Drop
    // it, so Finish Review starts a fresh review instead.
    const review = payload.pullRequestReview;
    if (
      review?.state === 'PENDING' &&
      review.comments?.totalCount === 0 &&
      !review.body?.trim()
    ) {
      await discardReview(t, review.id);
    }
    return c.body(null, 204);
  });

/**
 * The comment named in the route, if it is on this PR and the caller wrote
 * it. Repo admins can delete others' comments on GitHub; this API only lets
 * people change their own.
 */
async function ownComment(
  c: Context,
  t: Target,
  commentId: string,
): Promise<{ id: string } | { error: Response }> {
  if (!NODE_ID_RE.test(commentId)) {
    return { error: failure(c, 404, 'not_found', 'Comment not found') };
  }
  const found = await lookup(c, t, commentId);
  if ('error' in found) return found;
  const node = found.node;
  // Only a comment answers `viewerDidAuthor`; a thread id here is no comment.
  if (!node?.id || node.viewerDidAuthor === undefined) {
    return { error: failure(c, 404, 'not_found', 'Comment not found') };
  }
  if (!node.viewerDidAuthor) {
    return {
      error: failure(
        c,
        403,
        'not_author',
        'You can only change your own comments',
      ),
    };
  }
  return { id: node.id };
}
