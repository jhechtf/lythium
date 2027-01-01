import type {
  CheckState,
  MergeBlockReason,
  OverallCheckState,
  PRState,
  ReviewerState,
  StackReviewState,
} from '@lythium/api/types';

/** Color of a status dot or chip. */
export type Tone = 'good' | 'warn' | 'bad' | 'neutral';

type Label = { text: string; tone: Tone };

export const PR_STATES: Record<PRState, Label> = {
  open: { text: 'Open', tone: 'good' },
  draft: { text: 'Draft', tone: 'neutral' },
  closed: { text: 'Closed', tone: 'bad' },
  merged: { text: 'Merged', tone: 'neutral' },
};

export const CI_STATES: Record<OverallCheckState, Label> = {
  passed: { text: 'CI passed', tone: 'good' },
  running: { text: 'CI running', tone: 'warn' },
  failed: { text: 'CI failed', tone: 'bad' },
  none: { text: 'No checks', tone: 'neutral' },
  unknown: { text: 'CI status unknown', tone: 'neutral' },
};

export const CHECK_STATES: Record<CheckState, Label> = {
  passed: { text: 'Passed', tone: 'good' },
  running: { text: 'Running', tone: 'warn' },
  failed: { text: 'Failed', tone: 'bad' },
  skipped: { text: 'Skipped', tone: 'neutral' },
};

export const REVIEWER_STATES: Record<ReviewerState, Label> = {
  in_review: { text: 'Review pending', tone: 'warn' },
  approved: { text: 'Approved', tone: 'good' },
  changes_requested: { text: 'Changes requested', tone: 'bad' },
};

/** A whole PR's review state, as the stack lists it. */
export const STACK_REVIEW_STATES: Record<StackReviewState, Label> = {
  ...REVIEWER_STATES,
  none: { text: 'No reviews yet', tone: 'neutral' },
};

export const MERGE_BLOCKERS: Record<MergeBlockReason, string> = {
  draft: 'This PR is a draft',
  closed: 'This PR is closed',
  conflicts: 'Merge conflicts',
  mergeability_unknown: 'GitHub is still checking for conflicts',
  failing_checks: 'Checks are failing',
  pending_reviews: 'Waiting for review',
  changes_requested: 'Changes requested',
  blocked_by_parent: 'The PR below it in the stack is not merged',
  parent_unresolved: 'The PR below it in the stack is unclear',
  stale_base: 'Needs a new base: its parent is already merged',
  branch_protection: 'Blocked by branch protection',
};
