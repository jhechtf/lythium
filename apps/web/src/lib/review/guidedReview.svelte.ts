import type {
  CreateReviewCommentRequest,
  PendingReview,
  ReviewComment,
  ReviewCommentsResponse,
  ReviewGroupsResponse,
  ReviewProgressResponse,
  SubmitReviewRequest,
} from '@lythium/api/types';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type { ApiError, ApiResult, GuidedApi } from './guidedApi.ts';

/** Where a guided file card sits: a group's id, or the unassigned changes. */
export type EntryBucket = number | 'unassigned';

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

/** Ids of the comments shown here that are pending in review `id`. */
function shownPending(data: ReviewCommentsResponse, id: string): Set<string> {
  return new Set(
    data.files.flatMap((f) =>
      f.threads.flatMap((t) =>
        t.comments
          .filter((c) => c.pending && c.reviewId === id)
          .map((c) => c.id),
      ),
    ),
  );
}

/**
 * `items`, with `item` at the end unless its id is there already. One that's
 * there came from a refresh after the write, so it's at least as new.
 */
function withItem<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((i) => i.id === item.id) ? items : [...items, item];
}

/** The same threads with comment `id` changed by `change`, if it's shown. */
function withComment(
  data: ReviewCommentsResponse,
  id: string,
  change: (comment: ReviewComment) => ReviewComment,
): ReviewCommentsResponse {
  return {
    ...data,
    files: data.files.map((f) => ({
      ...f,
      threads: f.threads.map((t) =>
        t.comments.some((c) => c.id === id)
          ? {
              ...t,
              comments: t.comments.map((c) => (c.id === id ? change(c) : c)),
            }
          : t,
      ),
    })),
  };
}

/**
 * The same threads without comment `id`. A thread left empty goes too, and a
 * pending comment no longer counts toward its draft. The draft itself stays:
 * only a read can tell whether the API dropped it once it was empty.
 */
function withoutComment(
  data: ReviewCommentsResponse,
  id: string,
): ReviewCommentsResponse {
  const gone = data.files
    .flatMap((f) => f.threads.flatMap((t) => t.comments))
    .find((c) => c.id === id);
  // A refresh already left it out, and counted without it.
  if (!gone) return data;
  const draft = data.pendingReview;
  const counted = gone.pending && draft !== null && gone.reviewId === draft.id;
  return {
    ...data,
    pendingReview:
      draft && counted
        ? { ...draft, commentCount: Math.max(0, draft.commentCount - 1) }
        : draft,
    files: data.files
      .map((f) => ({
        ...f,
        threads: f.threads.flatMap((t) => {
          if (!t.comments.some((c) => c.id === id)) return [t];
          const comments = t.comments.filter((c) => c.id !== id);
          if (comments.length === 0) return [];
          // `pending` describes the root, which may have been the one deleted.
          return [{ ...t, pending: comments[0].pending, comments }];
        }),
      }))
      .filter((f) => f.threads.length > 0),
  };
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

const fileMarkKey = (bucket: EntryBucket, key: string) => `${bucket}|${key}`;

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
  /**
   * The draft in the last read, and how many of its comments that read counted
   * but didn't list, e.g. because it was truncated.
   */
  private unlisted: { id: string; count: number } | null = null;
  /** Drafts Finish Review published; a late answer may still name one. */
  private submittedDrafts = new Set<string>();
  /** Counts submitted reviews, to spot writes that one overtook. */
  private submits = 0;
  /**
   * Groups already reviewed when progress first loaded: their cards start
   * viewed. Read once, so later group marks never change file marks.
   */
  private seeded = new SvelteSet<number>();
  private seededOnce = false;
  /** Viewed marks the reviewer set on cards, for this page only. */
  private fileMarks = new SvelteMap<string, boolean>();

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
    if (this.progress.state === 'ready' && !this.seededOnce) {
      this.seededOnce = true;
      for (const id of this.progress.data.groups.reviewedIds) {
        this.seeded.add(id);
      }
    }
  }

  /**
   * Whether the reviewer marked a guided card viewed. Cards are told apart by
   * entry, not path: two ranges of one file, or one file in two groups, each
   * have their own mark. Marks are never saved.
   */
  isFileViewed(bucket: EntryBucket, key: string): boolean {
    return (
      this.fileMarks.get(fileMarkKey(bucket, key)) ??
      (bucket !== 'unassigned' && this.seeded.has(bucket))
    );
  }

  /** Marks one card viewed or not, on this page only; nothing is sent. */
  setFileViewed(bucket: EntryBucket, key: string, viewed: boolean) {
    this.fileMarks.set(fileMarkKey(bucket, key), viewed);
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
    if (result.ok) {
      const draft = result.data.pendingReview;
      this.unlisted = draft && {
        id: draft.id,
        count: Math.max(
          0,
          draft.commentCount - shownPending(result.data, draft.id).size,
        ),
      };
    }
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
    const { submits } = this;
    const result = await this.api.createComment({
      ...req,
      commitId: this.headSha,
    });
    if (result.ok) {
      this.updateComments(submits, (data) => {
        const { thread, pendingReview } = result.data;
        // A refresh may already have it.
        const files = data.files.some((f) => f.path === thread.path)
          ? data.files.map((f) =>
              f.path === thread.path
                ? { ...f, threads: withItem(f.threads, thread) }
                : f,
            )
          : [...data.files, { path: thread.path, threads: [thread] }];
        return this.withDraft({ ...data, files }, pendingReview);
      });
    }
    return result;
  }

  /** Replies in the reviewer's pending review; it stays unpublished. */
  async reply(threadId: string, body: string) {
    const { submits } = this;
    const result = await this.api.reply(threadId, body);
    if (result.ok) {
      const { comment, pendingReview } = result.data;
      this.updateComments(submits, (data) =>
        this.withDraft(
          {
            ...data,
            files: data.files.map((f) => ({
              ...f,
              threads: f.threads.map((t) =>
                t.id === result.data.threadId
                  ? { ...t, comments: withItem(t.comments, comment) }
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

  /** Saves new Markdown for one of the reviewer's own comments. */
  async editComment(commentId: string, body: string) {
    const { submits } = this;
    const result = await this.api.updateComment(commentId, body);
    if (result.ok) {
      const saved = result.data.comment;
      this.updateComments(submits, (data) =>
        withComment(data, commentId, (shown) => ({
          ...saved,
          // Finish Review may have published it while the edit was saving.
          pending:
            saved.pending &&
            shown.pending &&
            !(saved.reviewId && this.submittedDrafts.has(saved.reviewId)),
        })),
      );
    }
    return result;
  }

  /** Deletes one of the reviewer's own comments; its thread goes once empty. */
  async deleteComment(commentId: string) {
    const { submits } = this;
    const result = await this.api.deleteComment(commentId);
    if (result.ok) {
      this.updateComments(submits, (data) => withoutComment(data, commentId));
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
      this.submits++;
      if (result.data.fromPending) {
        // The API names the draft it submitted, which may never have been
        // shown here. One that was shown can't be pending any longer either.
        for (const id of [submitted, result.data.nodeId]) {
          if (!id) continue;
          this.submittedDrafts.add(id);
          // Its comments are published now, even if the reload below fails.
          if (this.comments.state === 'ready') {
            this.comments = {
              state: 'ready',
              data: published(this.comments.data, id),
            };
          }
        }
      }
      void this.loadComments();
    }
    return result;
  }

  /**
   * Takes a write's draft, counting each of its comments once: answers to
   * overlapping writes can each count from the same earlier draft.
   */
  private withDraft(
    data: ReviewCommentsResponse,
    draft: PendingReview,
  ): ReviewCommentsResponse {
    // Submitted before this answer arrived: the comment is public by now.
    if (this.submittedDrafts.has(draft.id)) return published(data, draft.id);
    const unlisted = this.unlisted?.id === draft.id ? this.unlisted.count : 0;
    const known = unlisted + shownPending(data, draft.id).size;
    const commentCount = Math.max(draft.commentCount, known);
    return { ...data, pendingReview: { ...draft, commentCount } };
  }

  /** Applies a write that started when `submits` reviews had been submitted. */
  private updateComments(
    submits: number,
    change: (data: ReviewCommentsResponse) => ReviewCommentsResponse,
  ) {
    if (this.comments.state === 'ready') {
      this.comments = { state: 'ready', data: change(this.comments.data) };
      // The read under way may predate this change: replace it. After a submit
      // meanwhile, only a read can tell whether the write's draft is still open.
      if (this.readingComments || submits !== this.submits) {
        void this.loadComments();
      }
    } else {
      void this.loadComments();
    }
  }
}
