import type {
  CreateReviewCommentRequest,
  PendingReview,
  ReviewCommentsResponse,
  ReviewGroupsResponse,
  ReviewProgressResponse,
  SubmitReviewRequest,
} from '@lythium/api/types';
import type { ApiError, ApiResult, GuidedApi } from './guidedApi.ts';

export type Loadable<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'error'; error: ApiError };

const loading = { state: 'loading' } as const;

function loaded<T>(result: ApiResult<T>): Loadable<T> {
  return result.ok
    ? { state: 'ready', data: result.data }
    : { state: 'error', error: result.error };
}

/**
 * Takes a write's draft, counting each of its comments shown here once:
 * answers to overlapping writes can each count from the same earlier draft.
 */
function withDraft(
  data: ReviewCommentsResponse,
  draft: PendingReview,
): ReviewCommentsResponse {
  const ids = new Set(
    data.files.flatMap((f) =>
      f.threads.flatMap((t) =>
        t.comments
          .filter((c) => c.pending && c.reviewId === draft.id)
          .map((c) => c.id),
      ),
    ),
  );
  const commentCount = Math.max(draft.commentCount, ids.size);
  return { ...data, pendingReview: { ...draft, commentCount } };
}

/** `items` with `item` in place of the one with its id, or added at the end. */
function upsert<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((i) => i.id === item.id)
    ? items.map((i) => (i.id === item.id ? item : i))
    : [...items, item];
}

/** The same threads once review `id` is submitted; a newer draft stays pending. */
function published(
  data: ReviewCommentsResponse,
  id: string,
): ReviewCommentsResponse {
  const done = (reviewId: string | null) => reviewId === id;
  return {
    ...data,
    pendingReview: data.pendingReview?.id === id ? null : data.pendingReview,
    files: data.files.map((f) => ({
      ...f,
      threads: f.threads.map((t) => ({
        ...t,
        pending: t.pending && !done(t.comments[0]?.reviewId ?? null),
        comments: t.comments.map((c) =>
          done(c.reviewId) ? { ...c, pending: false } : c,
        ),
      })),
    })),
  };
}

/**
 * Guided review state for one PR at the head sha the page's diff was read
 * at: its groups, the reviewer's own progress, and the review threads
 * (including the reviewer's pending comments). Writes only change local
 * state once the API has saved them.
 */
export class GuidedReviewState {
  groups = $state.raw<Loadable<ReviewGroupsResponse>>(loading);
  progress = $state.raw<Loadable<ReviewProgressResponse>>(loading);
  comments = $state.raw<Loadable<ReviewCommentsResponse>>(loading);
  /** Why the comments on screen couldn't be refreshed. */
  commentsError = $state.raw<ApiError | null>(null);
  /** Group whose reviewed mark is being saved. */
  savingGroup = $state<number | null>(null);
  /** Why the last reviewed mark wasn't saved; cleared by the next attempt. */
  markError = $state<string | null>(null);

  readonly api: GuidedApi;
  /** The head sha of the diff on screen. */
  readonly headSha: string;
  /** Counts comment reads, so only the newest one's answer is used. */
  private commentsRead = 0;
  private readingComments = false;

  constructor(api: GuidedApi, headSha: string) {
    this.api = api;
    this.headSha = headSha;
  }

  /**
   * The PR moved on since the diff was read: groups and progress belong to
   * another head, so ranges may not match what's on screen and marks would
   * land on code the reviewer hasn't seen. Writes are refused until a reload.
   */
  get stale(): boolean {
    const shas = [this.groups, this.progress, this.comments].flatMap((l) =>
      l.state === 'ready' ? [l.data.headSha] : [],
    );
    return shas.some((sha) => sha !== this.headSha);
  }

  get reviewedIds(): number[] {
    return this.progress.state === 'ready'
      ? this.progress.data.groups.reviewedIds
      : [];
  }

  load() {
    return Promise.all([
      this.loadGroups(),
      this.loadProgress(),
      this.loadComments(),
    ]);
  }

  async loadGroups() {
    this.groups = loading;
    this.groups = loaded(await this.api.groups());
  }

  /**
   * Reads the saved groups again after a change, keeping the current ones on
   * screen meanwhile. True once the reload succeeded.
   */
  async refreshGroups(): Promise<boolean> {
    const result = await this.api.groups();
    if (result.ok) {
      this.groups = { state: 'ready', data: result.data };
    } else if (this.groups.state !== 'ready') {
      this.groups = { state: 'error', error: result.error };
    }
    return result.ok;
  }

  async loadProgress() {
    this.progress = loading;
    this.progress = loaded(await this.api.progress());
  }

  async loadComments() {
    // Keep threads on screen while they reload.
    if (this.comments.state !== 'ready') this.comments = loading;
    const read = ++this.commentsRead;
    this.readingComments = true;
    const result = await this.api.comments();
    // A newer read started, e.g. after a save this answer may not include.
    if (read !== this.commentsRead) return;
    this.readingComments = false;
    // A failed refresh keeps the threads already shown, saved ones included.
    const refresh = this.comments.state === 'ready';
    this.commentsError = refresh && !result.ok ? result.error : null;
    if (result.ok || !refresh) this.comments = loaded(result);
  }

  /** Saves the reviewer's mark on a group; true once the API has it. */
  async setReviewed(id: number, reviewed: boolean): Promise<boolean> {
    if (this.stale || this.savingGroup !== null) return false;
    this.savingGroup = id;
    this.markError = null;
    try {
      const result = await this.api.setGroupReviewed(id, reviewed);
      if (!result.ok) {
        this.markError =
          result.error.status === 409
            ? 'This pull request has new commits. Reload to review them.'
            : result.error.message;
        return false;
      }
      const progress = this.progress;
      if (progress.state === 'ready') {
        const ids = progress.data.groups.reviewedIds.filter((g) => g !== id);
        if (reviewed) ids.push(id);
        ids.sort((a, b) => a - b);
        this.progress = {
          state: 'ready',
          data: {
            ...progress.data,
            groups: {
              ...progress.data.groups,
              reviewed: ids.length,
              reviewedIds: ids,
            },
          },
        };
      } else {
        // Progress never loaded: read it now that the mark is saved.
        void this.loadProgress();
      }
      return true;
    } finally {
      this.savingGroup = null;
    }
  }

  /** Starts a thread in the reviewer's pending review; it stays unpublished. */
  async addComment(req: Omit<CreateReviewCommentRequest, 'commitId'>) {
    const result = await this.api.createComment({
      ...req,
      commitId: this.headSha,
    });
    if (result.ok) {
      this.updateComments((data) => {
        const { thread, pendingReview } = result.data;
        // A refresh may already have it.
        const files = data.files.some((f) => f.path === thread.path)
          ? data.files.map((f) =>
              f.path === thread.path
                ? { ...f, threads: upsert(f.threads, thread) }
                : f,
            )
          : [...data.files, { path: thread.path, threads: [thread] }];
        return withDraft({ ...data, files }, pendingReview);
      });
    }
    return result;
  }

  /** Replies in the reviewer's pending review; it stays unpublished. */
  async reply(threadId: string, body: string) {
    const result = await this.api.reply(threadId, body);
    if (result.ok) {
      const { comment, pendingReview } = result.data;
      this.updateComments((data) =>
        withDraft(
          {
            ...data,
            files: data.files.map((f) => ({
              ...f,
              threads: f.threads.map((t) =>
                t.id === result.data.threadId
                  ? { ...t, comments: upsert(t.comments, comment) }
                  : t,
              ),
            })),
          },
          pendingReview,
        ),
      );
    }
    return result;
  }

  /** Finish Review: submits the pending review, which publishes its comments. */
  async finish(req: Omit<SubmitReviewRequest, 'commitId'>) {
    // The draft being submitted; comments saved meanwhile may start another.
    const submitted =
      this.comments.state === 'ready'
        ? this.comments.data.pendingReview?.id
        : undefined;
    const result = await this.api.submitReview({
      ...req,
      commitId: this.headSha,
    });
    if (result.ok) {
      // Its comments are published now, even if the reload below fails.
      const shown = this.comments;
      if (result.data.fromPending && submitted && shown.state === 'ready') {
        this.comments = {
          state: 'ready',
          data: published(shown.data, submitted),
        };
      }
      void this.loadComments();
    }
    return result;
  }

  private updateComments(
    change: (data: ReviewCommentsResponse) => ReviewCommentsResponse,
  ) {
    if (this.comments.state === 'ready') {
      this.comments = { state: 'ready', data: change(this.comments.data) };
      // The read under way may predate this change: replace it.
      if (this.readingComments) void this.loadComments();
    } else {
      void this.loadComments();
    }
  }
}
