export interface GitHubRef {
  ref: string;
  sha: string;
  label: string;
}

export interface StackPR {
  number: number;
  title: string;
  html_url: string;
  head: GitHubRef;
  base: GitHubRef;
}

export interface DiffFile {
  filename: string;
  status:
    | 'added'
    | 'removed'
    | 'modified'
    | 'renamed'
    | 'copied'
    | 'changed'
    | 'unchanged';
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
  previous_filename?: string;
}

export interface StackDiff {
  stats: {
    ahead_by: number;
    behind_by: number;
    total_commits: number;
  };
  files: DiffFile[];
}

export interface StackItem {
  pr: StackPR;
  diff: StackDiff;
}

export interface StackDiffResponse {
  stack: StackItem[];
}

export type PRState = 'open' | 'draft' | 'closed' | 'merged';

export type ReviewerState = 'in_review' | 'approved' | 'changes_requested';

export interface PRReviewer {
  login: string;
  state: ReviewerState;
}

export type MergeBlockReason =
  | 'draft'
  | 'closed'
  | 'conflicts'
  /** GitHub hasn't finished computing mergeability yet (`mergeable: null`). */
  | 'mergeability_unknown'
  | 'failing_checks'
  | 'pending_reviews'
  | 'changes_requested'
  /** The stack parent isn't merged (open, closed unmerged or not submitted). */
  | 'blocked_by_parent'
  /**
   * The stack parent can't be determined for sure: the stack metadata in the
   * PR body disagrees with the PR's base, or only closed-unmerged PRs come
   * from the base branch. `detail` says which.
   */
  | 'parent_unresolved'
  /** The parent is merged but this PR still targets its branch: retarget first. */
  | 'stale_base'
  | 'branch_protection';

export interface MergeBlocker {
  reason: MergeBlockReason;
  detail?: string;
}

export interface MergeStatus {
  /** True only when the PR is open, not draft, and nothing blocks it. */
  mergeable: boolean;
  blocked_by: MergeBlocker[];
}

export interface PRLatestCommit {
  sha: string;
  short_sha: string;
  committed_at: string | null;
  message: string;
}

/** Normalized state of one check. */
export type CheckState = 'passed' | 'running' | 'failed' | 'skipped';

/**
 * Overall CI state: `failed` if any check failed, else `running` if any is
 * still going, else `passed`. `none` means the head sha has no checks.
 */
/**
 * `unknown`: the check list was too long to fetch in full and nothing seen
 * failed or is running, so the PR can't be reported as passed.
 */
export type OverallCheckState =
  'passed' | 'running' | 'failed' | 'none' | 'unknown';

export interface PRCheck {
  name: string;
  /** `check_run` (Checks API) or `status` (legacy commit status). */
  source: 'check_run' | 'status';
  /** GitHub's raw status, e.g. `queued`, `in_progress`, `completed`. */
  status: string;
  /** GitHub's raw conclusion; null until the check completes. */
  conclusion: string | null;
  state: CheckState;
  started_at: string | null;
  completed_at: string | null;
  /** Null while running, and always null for commit statuses. */
  duration_seconds: number | null;
  url: string | null;
}

export interface PRChecksResponse {
  state: OverallCheckState;
  counts: Record<CheckState, number>;
  total: number;
  /** True when GitHub had more checks than the API fetches (1000 per list). */
  truncated: boolean;
  /** The build is the set of checks on the PR's head sha. */
  build: {
    sha: string;
    short_sha: string;
    /** Earliest check start. */
    started_at: string | null;
    /** Latest check finish; null while any check is running. */
    completed_at: string | null;
  };
  checks: PRCheck[];
}

export interface PRDetailsResponse {
  number: number;
  title: string;
  /** The description's Markdown source. */
  body: string | null;
  /**
   * The description as GitHub rendered and sanitized it; null when empty.
   * Images from private repositories have signed URLs that expire within
   * minutes, so don't store it.
   */
  body_html: string | null;
  html_url: string;
  state: PRState;
  author: string | null;
  head: GitHubRef;
  base: GitHubRef;
  labels: { name: string; color: string }[];
  reviewers: PRReviewer[];
  stats: { files_changed: number; additions: number; deletions: number };
  latest_commit: PRLatestCommit | null;
  /**
   * Number of the unmerged parent PR when stacked (open, or closed without
   * merging), or the merged parent this PR still targets. Null otherwise.
   */
  parent_pr: number | null;
  merge: MergeStatus;
}

// ---------------------------------------------------------------------------
// Stack summary (LYT-54)
// ---------------------------------------------------------------------------

/**
 * A PR's reviews as one state: `changes_requested` if anyone asks for changes,
 * else `in_review` if a requested review is pending, else `approved` if anyone
 * approved, else `none`.
 */
export type StackReviewState = ReviewerState | 'none';

/** Where a PR sits relative to the selected one: below, itself, or above. */
export type StackRole = 'base' | 'selected' | 'child';

export interface StackSummaryPR {
  number: number;
  title: string;
  html_url: string;
  state: PRState;
  review_state: StackReviewState;
  /** `unknown` also when the token may not read checks. */
  checks_state: OverallCheckState;
  additions: number;
  deletions: number;
  /** Branch names: the PR's own, and the one it merges into. */
  head_ref: string;
  base_ref: string;
  role: StackRole;
  /**
   * The PR in `stack` this one is based on; null for the first. Stacks can
   * fork, so this is not always the previous entry.
   */
  parent: number | null;
}

export interface StackSummaryResponse {
  /**
   * The open PRs below the selected one, the selected one, then everything
   * stacked on it, parents always before their children. Where the stack
   * forks above the selected PR every branch is included; branches off the
   * PRs below it are not.
   */
  stack: StackSummaryPR[];
  /** The selected PR's 1-based place from the bottom ("3 of 5"). */
  position: number;
  size: number;
  /** The stack is longer than the API reads; some PRs are missing. */
  truncated: boolean;
  /**
   * The parent PR that blocks merging the selected one. It may be missing
   * from `stack`, which only lists open PRs (e.g. a parent closed unmerged).
   */
  blocking_parent: number | null;
  /** Merge status of the selected PR, as in `PRDetailsResponse`. */
  merge: MergeStatus;
}

// ---------------------------------------------------------------------------
// Submitting a review (LYT-57)
// ---------------------------------------------------------------------------

export type ReviewEvent = 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';

/** `POST …/reviews`: the "Finish Review" button. */
export interface SubmitReviewRequest {
  event: ReviewEvent;
  /** Summary comment. Required for REQUEST_CHANGES and COMMENT unless a pending review holds comments. */
  body?: string;
  /**
   * The head sha the reviewer looked at. When the PR has moved on since,
   * the API answers 409 (`stale_head`) instead of reviewing code the reviewer
   * hasn't seen; resend without it to review the current head anyway.
   */
  commitId?: string;
}

export interface SubmitReviewResponse {
  id: number;
  /** The same review's GraphQL id, as in `PendingReview.id`. */
  nodeId: string | null;
  /** GitHub's review state, e.g. `APPROVED`, `CHANGES_REQUESTED`, `COMMENTED`. */
  state: string;
  body: string | null;
  /** The commit the review applies to. */
  commitId: string | null;
  htmlUrl: string | null;
  submittedAt: string | null;
  /** True when this submitted the caller's pending review (with its comments). */
  fromPending: boolean;
}

/**
 * `code` on a failed submit, next to `error`:
 * - `own_pr` (422): the author can't approve or request changes on their own PR
 * - `body_required` (400): REQUEST_CHANGES and COMMENT need a summary
 * - `stale_head` (409): `commitId` isn't the PR's head (`headSha` is), or the
 *   caller's pending review is on an older commit (`pendingCommitId`) and the
 *   event isn't COMMENT. A pending review can't be moved to a new commit, so
 *   only a comment review can publish it.
 * - `rejected` (422): GitHub refused the review; `error` is its reason
 */
export type SubmitReviewErrorCode =
  'own_pr' | 'body_required' | 'stale_head' | 'rejected';

// ---------------------------------------------------------------------------
// Review comments (LYT-56)
// ---------------------------------------------------------------------------

/** Which side of the diff a line is on: `LEFT` is the base, `RIGHT` the head. */
export type DiffSide = 'LEFT' | 'RIGHT';

export interface ReviewCommentAuthor {
  login: string;
  /** GitHub numeric user id; null for actors without one. */
  id: number | null;
  avatarUrl: string | null;
}

/**
 * One inline review comment. `id` is GitHub's node id (stable; use it to
 * edit or delete). Pending comments are visible only to their author.
 */
export interface ReviewComment {
  id: string;
  /** Null when the author's account was deleted. */
  author: ReviewCommentAuthor | null;
  /** Markdown. */
  body: string;
  createdAt: string;
  updatedAt: string;
  lastEditedAt: string | null;
  /** In the caller's pending review: published only by Finish Review. */
  pending: boolean;
  /** Node id of the review holding the comment. */
  reviewId: string | null;
  /** Node id of the comment this one replies to. */
  replyToId: string | null;
  htmlUrl: string | null;
  viewerDidAuthor: boolean;
  viewerCanUpdate: boolean;
  viewerCanDelete: boolean;
}

/**
 * A review thread: a root comment on a line or line range, and its replies
 * (oldest first). Lines are file line numbers on `side` (`startLine`/
 * `startSide` for a range). `line` is null when the thread is outdated;
 * `originalLine` is where it was made.
 */
export interface ReviewThread {
  /** GitHub's node id; reply with `POST …/review-threads/:id/replies`. */
  id: string;
  path: string;
  side: DiffSide;
  line: number | null;
  startSide: DiffSide | null;
  startLine: number | null;
  originalLine: number | null;
  originalStartLine: number | null;
  subjectType: 'LINE' | 'FILE';
  isOutdated: boolean;
  isResolved: boolean;
  viewerCanReply: boolean;
  /** The diff excerpt the root comment was made on. */
  diffHunk: string | null;
  /** The root comment is in the caller's pending review. */
  pending: boolean;
  comments: ReviewComment[];
}

/** The caller's pending (draft) review; Finish Review publishes it. */
export interface PendingReview {
  id: string;
  /** The commit it is attached to (fixed when it was started). */
  commitId: string | null;
  commentCount: number;
}

/** `GET …/review-comments`: threads grouped by file, then line. */
export interface ReviewCommentsResponse {
  headSha: string;
  /** Files sorted by path; threads by line (outdated ones by original line). */
  files: { path: string; threads: ReviewThread[] }[];
  pendingReview: PendingReview | null;
  /** True when GitHub had more threads or replies than were read. */
  truncated: boolean;
}

/**
 * `POST …/review-comments`: start a thread on a line (or `startLine`..`line`)
 * in the caller's pending review. Nothing is published until Finish Review.
 */
export interface CreateReviewCommentRequest {
  path: string;
  line: number;
  /** Default `RIGHT`. */
  side?: DiffSide;
  startLine?: number;
  /** Default: `side`. */
  startSide?: DiffSide;
  body: string;
  /** The head sha the reviewer looked at; a different head → 409 `stale_head`. */
  commitId?: string;
}

export interface CreateReviewCommentResponse {
  thread: ReviewThread;
  pendingReview: PendingReview;
}

/** `POST …/review-threads/:thread_id/replies`, held in the pending review. */
export interface ReplyReviewCommentRequest {
  body: string;
}

export interface ReplyReviewCommentResponse {
  threadId: string;
  comment: ReviewComment;
  pendingReview: PendingReview;
}

/** `PATCH …/review-comments/:comment_id`: the caller's own comments only. */
export interface UpdateReviewCommentRequest {
  body: string;
}

export interface UpdateReviewCommentResponse {
  comment: ReviewComment;
}

/**
 * `code` on a failed comment request, next to `error`:
 * - `not_found` (404): no such comment or thread on this PR (or it is someone
 *   else's pending comment, which only its author can see)
 * - `not_author` (403): only the comment's author may edit or delete it
 * - `stale_head` (409): `commitId` isn't the PR's head (`headSha` is), or the
 *   caller's pending review is on an older commit (`pendingCommitId`); finish
 *   that review before commenting on the new commits
 * - `rejected` (422): GitHub refused the change; `error` is its reason
 */
export type ReviewCommentErrorCode =
  'not_found' | 'not_author' | 'stale_head' | 'rejected';

// ---------------------------------------------------------------------------
// Merging a PR (LYT-58)
// ---------------------------------------------------------------------------

export type MergeMethod = 'merge' | 'squash' | 'rebase';

/** `POST …/pr/:pr_number/merge`: merges this PR only, never its stack. */
export interface MergePRRequest {
  method: MergeMethod;
  /** Delete the head branch once the merge is confirmed. Default false. */
  delete_branch?: boolean;
  /**
   * The head sha the caller looked at. When the PR has moved on since, the
   * API answers 409 (`stale_head`) instead of merging unseen code. Without
   * it, the head the API reads is pinned for the merge.
   */
  sha?: string;
}

/**
 * Why the head branch was or wasn't deleted.
 * - `not_requested`: `delete_branch` was false
 * - `deleted`: the branch is gone
 * - `already_deleted`: it was gone already (e.g. the repo deletes merged branches)
 * - `skipped`: not attempted for safety; `reason` says why
 * - `failed`: GitHub refused or didn't answer; `error` says why. The merge
 *   still happened: don't retry it
 */
export type BranchDeletionStatus =
  'not_requested' | 'deleted' | 'already_deleted' | 'skipped' | 'failed';

export type BranchDeletionSkipReason =
  /** The head repository (e.g. a fork) no longer exists. */
  | 'head_repo_unavailable'
  /** The head branch is its repository's default branch. */
  | 'default_branch'
  /** The head branch is the PR's own base. */
  | 'base_branch'
  | 'protected_branch'
  /** The branch has commits beyond the merged head: deleting would lose them. */
  | 'branch_moved';

export interface BranchDeletion {
  status: BranchDeletionStatus;
  /** `owner/repo` of the head repository; null when not requested or unknown. */
  repository: string | null;
  /** The head branch; null when not requested. */
  ref: string | null;
  reason?: BranchDeletionSkipReason;
  error?: string;
}

/**
 * 200 from `POST …/merge`. Always means the PR is merged, even when branch
 * deletion failed: check `branch_deletion`, and never retry the merge.
 */
export interface MergePRResponse {
  merged: true;
  /** The merge (or squash / last rebased) commit sha. */
  sha: string;
  method: MergeMethod;
  /** The head sha that was merged. */
  head_sha: string;
  message: string | null;
  branch_deletion: BranchDeletion;
}

/**
 * `code` on a failed merge, next to `error`:
 * - `blocked` (409): `blocked_by` lists why, the same reasons as the PR
 *   details' `merge.blocked_by` (parent not merged, checks, reviews, …)
 * - `stale_head` (409): the head isn't `sha` from the request, or it moved
 *   while merging; `head_sha` is the head the API saw
 * - `rejected` (409): GitHub refused the merge (e.g. the method isn't
 *   allowed, required checks); `error` is its reason
 * - `outcome_unknown` (502/504): GitHub didn't answer clearly. The PR may be
 *   merged: re-read it before trying again
 */
export type MergePRErrorCode =
  'blocked' | 'stale_head' | 'rejected' | 'outcome_unknown';

/** The body of a failed merge with a `code` (409, or 502/504 `outcome_unknown`). */
export interface MergePRErrorResponse {
  error: string;
  code: MergePRErrorCode;
  /** With `blocked`. */
  blocked_by?: MergeBlocker[];
  /** With `stale_head`. */
  head_sha?: string;
}

// ---------------------------------------------------------------------------
// Guided review: groups (LYT-61)
// ---------------------------------------------------------------------------

/** `manual` (made by a person) or `ai` (accepted from guided clustering). */
export type ReviewGroupSource = 'manual' | 'ai';

/** A file in a group. A line range refers to the new file; null for the whole file. */
export interface ReviewGroupFile {
  path: string;
  startLine: number | null;
  endLine: number | null;
}

export interface ReviewGroup {
  id: number;
  name: string;
  description: string | null;
  /** 0-based display order. */
  position: number;
  source: ReviewGroupSource;
  /** GitHub user id of whoever made it; null for AI-generated groups. */
  createdBy: number | null;
  files: ReviewGroupFile[];
}

/** `GET …/groups` and `PUT …/groups`. */
export interface ReviewGroupsResponse {
  /** Groups belong to this head sha; a push starts over with none. */
  headSha: string;
  groups: ReviewGroup[];
  /** Changed files no group mentions (whole or as a line range), in PR order. */
  unassigned: string[];
  /** Number of files the PR changes. */
  totalFiles: number;
  /**
   * The caller may change these groups: they wrote the PR or can push to the
   * repo. The write routes check this again; it only decides what to offer.
   */
  canEdit: boolean;
}

/** A file entry in a request. Omit both lines for the whole file. */
export interface ReviewGroupFileInput {
  path: string;
  startLine?: number | null;
  endLine?: number | null;
}

/** `POST …/groups`. */
export interface CreateReviewGroupRequest {
  name: string;
  description?: string | null;
  files?: ReviewGroupFileInput[];
}

/**
 * `PATCH …/groups/:id`. `files` replaces the list; `addFiles`/`removeFiles`
 * edit it in place and can't be sent with `files`. `position` moves the group
 * (past the end → last).
 */
export interface UpdateReviewGroupRequest {
  name?: string;
  description?: string | null;
  position?: number;
  files?: ReviewGroupFileInput[];
  addFiles?: ReviewGroupFileInput[];
  removeFiles?: ReviewGroupFileInput[];
}

/** `PUT …/groups`: replace every group, in order. */
export interface ReplaceReviewGroupsRequest {
  groups: CreateReviewGroupRequest[];
  /** Defaults to `manual`; send `ai` when accepting a generated preview. */
  source?: ReviewGroupSource;
}

// ---------------------------------------------------------------------------
// Guided review: progress (LYT-62). Private to the caller, reset by a push.
// ---------------------------------------------------------------------------

/** `GET …/progress`: "3 of 7 groups reviewed", "4 of 12 viewed". */
export interface ReviewProgressResponse {
  /** Progress belongs to this head sha; a push starts over. */
  headSha: string;
  groups: {
    total: number;
    reviewed: number;
    /** Ascending. */
    reviewedIds: number[];
  };
  files: {
    /** Files the PR changes. */
    total: number;
    /** Viewed files that are still in the PR. */
    viewed: number;
    /** Sorted. */
    viewedPaths: string[];
  };
}

/** `PUT …/groups/:id/reviewed`. */
export interface SetGroupReviewedRequest {
  reviewed: boolean;
}

/** `PUT …/files/viewed`. */
export interface SetFilesViewedRequest {
  paths: string[];
  viewed: boolean;
}

// ---------------------------------------------------------------------------
// Guided review: AI clustering (LYT-63). A preview; nothing is saved until
// the client sends the groups to `PUT …/groups` with `source: 'ai'`.
// ---------------------------------------------------------------------------

/**
 * `feature`: by user-facing change, across layers. `layer`: data → API → UI
 * → tests → docs/config. `directory`: by path, no model call.
 */
export type ClusterStrategy = 'feature' | 'layer' | 'directory';

/** Target group count: coarse 2–4, balanced 4–6, fine 6–10 (a hint to the model). */
export type ClusterGranularity = 'coarse' | 'balanced' | 'fine';

/** Why the result came from directory grouping instead of the model. */
export type GenerateFallbackReason =
  | 'not_configured'
  | 'refused'
  | 'model_error'
  /** The instance's model-call budget is used up for now. */
  | 'rate_limited'
  /** Too many files to send in `maxChunks` chunks, even without excerpts. */
  | 'too_large';

/** `POST …/groups/generate`. */
export interface GenerateGroupsRequest {
  strategy: ClusterStrategy;
  /** Defaults to `balanced`. */
  granularity?: ClusterGranularity;
  /** Skip the cached preview for these settings and generate a new one. */
  regenerate?: boolean;
}

export interface GeneratedGroup {
  name: string;
  description: string | null;
  /** Whole files; together the groups cover every changed file exactly once. */
  files: string[];
  /**
   * 0–100. From the model: its estimate that every file belongs under the
   * group's name. From directory grouping: 100 for a single directory, and
   * for the "Other changes" catch-all the share of its files in its most
   * common top-level directory. "Unsorted files" (files the model didn't
   * place) is 0.
   */
  confidence: number;
}

export interface GenerateGroupsResponse {
  /** The preview is for this head sha; accept it before the next push. */
  headSha: string;
  strategy: ClusterStrategy;
  granularity: ClusterGranularity;
  groups: GeneratedGroup[];
  generatedBy: 'model' | 'directory';
  /** Model id when `generatedBy` is `model`. */
  model: string | null;
  /** Set when a `feature`/`layer` request fell back to directory grouping. */
  fallbackReason: GenerateFallbackReason | null;
  /** True when this is a stored preview for the same head sha and settings. */
  cached: boolean;
}

// ---------------------------------------------------------------------------
// Review inbox (LYT-59)
// ---------------------------------------------------------------------------

/**
 * Review status of an inbox PR, from GitHub's reviews (not the caller's own).
 * `approved` and `changes_requested` come from each reviewer's latest
 * effective decision and can both hold at once. `open` means no reviewer has
 * decided yet.
 */
export type InboxStatus = 'open' | 'changes_requested' | 'approved';

export type InboxGroupBy = 'none' | 'repository';

export interface InboxItem {
  /** `owner/name`, as GitHub spells it. */
  repository: string;
  number: number;
  title: string;
  html_url: string;
  author: string | null;
  /** Never empty: `['open']` when nobody has decided, else the decisions held. */
  statuses: InboxStatus[];
  /** Issue comments plus inline review comments. A lower bound when the PR has more than 100 review threads. */
  comments: number;
  additions: number;
  deletions: number;
  /**
   * Latest time review was requested from the caller; null when unknown or
   * when there is no request (the caller's own PRs).
   */
  requested_at: string | null;
}

export interface InboxRepository {
  name: string;
  /** Inbox PRs in this repository. */
  count: number;
}

export interface InboxGroup {
  repository: string;
  items: InboxItem[];
}

export interface InboxCounts {
  /** Every PR in the inbox: review requests and the caller's own open PRs. */
  total: number;
  /** "N reviews pending": every PR awaiting the caller's review. */
  pending: number;
  /** PRs holding each status (they overlap, so they can sum past `total`). */
  status: Record<InboxStatus, number>;
}

export interface InboxPagination {
  page: number;
  per_page: number;
  /** PRs matching the filters, across all pages. */
  total: number;
  total_pages: number;
}

interface InboxResponseBase {
  /**
   * Always the whole inbox, ignoring `status`, `repo`, `q` and the page, so
   * the filter chips and the sidebar don't shift as filters change.
   */
  counts: InboxCounts;
  repositories: InboxRepository[];
  /** The filtered PRs (`total`) and the page requested. */
  pagination: InboxPagination;
  /**
   * False when the inbox is known to be partial: more than the API reads
   * (100 PRs per search), GitHub flagged the search incomplete, or a PR
   * couldn't be read.
   * Counts then cover what was read.
   */
  complete: boolean;
}

/**
 * Items are ordered by `requested_at` (newest first, null last), then
 * repository (case-insensitive), then PR number (descending). Pages are cut
 * from that order before grouping.
 */
export interface InboxFlatResponse extends InboxResponseBase {
  group_by: 'none';
  items: InboxItem[];
}

/** The same page as the flat response, grouped; groups in order of first item. */
export interface InboxGroupedResponse extends InboxResponseBase {
  group_by: 'repository';
  groups: InboxGroup[];
}

export type InboxResponse = InboxFlatResponse | InboxGroupedResponse;

// ---------------------------------------------------------------------------
// Review context (LYT-119): unchanged files at the PR head, read-only.
// ---------------------------------------------------------------------------

export type ContextEntryType = 'file' | 'dir' | 'symlink' | 'submodule';

export interface ContextEntry {
  name: string;
  /** Full repository path. */
  path: string;
  type: ContextEntryType;
  /** Bytes, for files only. */
  size: number | null;
}

/** `GET …/context/tree?sha=&path=`: one folder at the head (`path` empty = root). */
export interface ContextTreeResponse {
  headSha: string;
  path: string;
  /** Folders first, then by name. */
  entries: ContextEntry[];
  /** GitHub lists at most 1000 entries; more may exist. */
  truncated: boolean;
}

export type ContextUnsupportedReason =
  'binary' | 'too_large' | 'symlink' | 'submodule' | 'directory';

/** `GET …/context/file?sha=&path=`: one file at the head, as text when possible. */
export type ContextFileResponse =
  | {
      headSha: string;
      path: string;
      kind: 'text';
      content: string;
      size: number;
    }
  | {
      headSha: string;
      path: string;
      kind: 'unsupported';
      reason: ContextUnsupportedReason;
      size: number | null;
    };

export type ContextErrorCode =
  | 'invalid_sha'
  | 'invalid_path'
  | 'stale_head'
  | 'not_found'
  | 'not_a_folder'
  | 'head_unavailable';
