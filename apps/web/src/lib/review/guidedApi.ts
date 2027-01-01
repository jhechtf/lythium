import type {
  CreateReviewCommentRequest,
  CreateReviewCommentResponse,
  CreateReviewGroupRequest,
  GenerateGroupsRequest,
  GenerateGroupsResponse,
  ReplaceReviewGroupsRequest,
  ReplyReviewCommentResponse,
  ReviewCommentsResponse,
  ReviewGroup,
  ReviewGroupsResponse,
  ReviewProgressResponse,
  SubmitReviewRequest,
  SubmitReviewResponse,
  UpdateReviewCommentResponse,
  UpdateReviewGroupRequest,
} from '@lythium/api/types';

/**
 * Browser calls for the guided review page. They go to the page's own
 * `guided/…` endpoints, which add the session token and forward to the API;
 * the token never reaches the browser.
 */

export type ApiError = {
  status: number;
  /** Safe to show: the API's message, or a generic one. */
  message: string;
  /** The API's error code, e.g. `stale_head`. */
  code?: string;
  /** With `stale_head`: the PR's current head. */
  headSha?: string;
  /** With 429: seconds until a retry can succeed. */
  retryAfter?: number;
};

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; error: ApiError };

type Fetch = typeof globalThis.fetch;

/** The base path of a PR's guided endpoints, e.g. `/pr/acme/web/7/guided`. */
export function guidedBase(owner: string, repo: string, number: number) {
  return `/pr/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${number}/guided`;
}

async function call<T>(
  fetch: Fetch,
  url: string,
  fallback: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET',
  body?: unknown,
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers:
        body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: { status: 0, message: fallback } };
  }
  if (res.status === 204) return { ok: true, data: undefined as T };
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    // Not JSON: an error page or a cut-off body.
  }
  if (res.ok && parsed !== null) return { ok: true, data: parsed as T };
  const info = (parsed ?? {}) as {
    error?: unknown;
    message?: unknown;
    code?: unknown;
    headSha?: unknown;
  };
  const message =
    typeof info.error === 'string' && info.error
      ? info.error
      : typeof info.message === 'string' && info.message
        ? info.message
        : fallback;
  const retryAfter = Number(res.headers.get('retry-after'));
  return {
    ok: false,
    error: {
      status: res.ok ? 502 : res.status,
      message,
      code: typeof info.code === 'string' ? info.code : undefined,
      headSha: typeof info.headSha === 'string' ? info.headSha : undefined,
      ...(retryAfter > 0 && { retryAfter }),
    },
  };
}

/** One JSON call to the page's own endpoints; never throws. */
export { call as apiCall };

export function createGuidedApi(
  base: string,
  fetch: Fetch = (...a) => globalThis.fetch(...a),
) {
  return {
    groups: () =>
      call<ReviewGroupsResponse>(
        fetch,
        `${base}/groups`,
        'Could not load the review groups',
      ),
    progress: () =>
      call<ReviewProgressResponse>(
        fetch,
        `${base}/progress`,
        'Could not load your review progress',
      ),
    comments: () =>
      call<ReviewCommentsResponse>(
        fetch,
        `${base}/comments`,
        'Could not load the review comments',
      ),
    /** A preview of generated groups; nothing is saved. */
    generateGroups: (req: GenerateGroupsRequest) =>
      call<GenerateGroupsResponse>(
        fetch,
        `${base}/groups/generate`,
        'Could not generate review groups',
        'POST',
        req,
      ),
    /** Replaces every group, in order. */
    replaceGroups: (req: ReplaceReviewGroupsRequest) =>
      call<ReviewGroupsResponse>(
        fetch,
        `${base}/groups`,
        'Could not save the review groups',
        'PUT',
        req,
      ),
    createGroup: (req: CreateReviewGroupRequest) =>
      call<ReviewGroup>(
        fetch,
        `${base}/groups`,
        'Could not create the review group',
        'POST',
        req,
      ),
    updateGroup: (id: number, req: UpdateReviewGroupRequest) =>
      call<ReviewGroup>(
        fetch,
        `${base}/groups/${encodeURIComponent(id)}`,
        'Could not save the review group',
        'PATCH',
        req,
      ),
    setGroupReviewed: (id: number, reviewed: boolean) =>
      call<void>(
        fetch,
        `${base}/groups/${encodeURIComponent(id)}/reviewed`,
        'Could not save the review mark',
        'PUT',
        { reviewed },
      ),
    createComment: (req: CreateReviewCommentRequest) =>
      call<CreateReviewCommentResponse>(
        fetch,
        `${base}/comments`,
        'Could not save the comment',
        'POST',
        req,
      ),
    reply: (threadId: string, body: string) =>
      call<ReplyReviewCommentResponse>(
        fetch,
        `${base}/threads/${encodeURIComponent(threadId)}/replies`,
        'Could not save the reply',
        'POST',
        { body },
      ),
    /** Edits one of the reviewer's own comments. */
    updateComment: (commentId: string, body: string) =>
      call<UpdateReviewCommentResponse>(
        fetch,
        `${base}/comments/${encodeURIComponent(commentId)}`,
        'Could not save the comment',
        'PATCH',
        { body },
      ),
    /** Deletes one of the reviewer's own comments; no body either way. */
    deleteComment: (commentId: string) =>
      call<void>(
        fetch,
        `${base}/comments/${encodeURIComponent(commentId)}`,
        'Could not delete the comment',
        'DELETE',
      ),
    submitReview: (req: SubmitReviewRequest) =>
      call<SubmitReviewResponse>(
        fetch,
        `${base}/review`,
        'Could not submit the review',
        'POST',
        req,
      ),
  };
}

export type GuidedApi = ReturnType<typeof createGuidedApi>;
