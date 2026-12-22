import type {
  DiffFile,
  DiffSide,
  ReviewGroup,
  ReviewGroupFile,
  ReviewThread,
} from '@lythium/api/types';
import type { DiffHunk, DiffRow } from './patch.ts';

/**
 * Pure helpers for the guided review page (LYT-48): group order, line-range
 * slicing of a file's diff, and where review threads sit in it.
 */

/** Groups in their saved display order. */
export function orderedGroups(groups: readonly ReviewGroup[]): ReviewGroup[] {
  return [...groups].sort((a, b) => a.position - b.position || a.id - b.id);
}

export type GroupStatus = 'reviewed' | 'current' | 'pending';

/** The open group is `current`; the others show the reviewer's own mark. */
export function groupStatus(
  id: number,
  selectedId: number | null,
  reviewedIds: readonly number[],
): GroupStatus {
  if (id === selectedId) return 'current';
  return reviewedIds.includes(id) ? 'reviewed' : 'pending';
}

/** Where a reviewer starts: the first group they haven't reviewed, else the first. */
export function firstGroupToReview(
  groups: readonly ReviewGroup[],
  reviewedIds: readonly number[],
): ReviewGroup | null {
  const ordered = orderedGroups(groups);
  return ordered.find((g) => !reviewedIds.includes(g.id)) ?? ordered[0] ?? null;
}

/** The group after `id` that isn't reviewed yet, wrapping around; null when none is left. */
export function nextGroupToReview(
  groups: readonly ReviewGroup[],
  id: number,
  reviewedIds: readonly number[],
): ReviewGroup | null {
  const ordered = orderedGroups(groups);
  const at = ordered.findIndex((g) => g.id === id);
  for (let i = 1; i < ordered.length; i++) {
    const group = ordered[(at + i) % ordered.length];
    if (group.id !== id && !reviewedIds.includes(group.id)) return group;
  }
  return null;
}

/** One file card in a group: a whole file or one line range of it. */
export type GroupEntry = {
  /** Unique within the group, stable across renders. */
  key: string;
  path: string;
  /** Null when the PR's diff doesn't have the file (e.g. a stale group). */
  file: DiffFile | null;
  startLine: number | null;
  endLine: number | null;
};

/** A group's file entries, in the order they were saved. */
export function groupEntries(
  files: readonly ReviewGroupFile[],
  diffFiles: readonly DiffFile[],
): GroupEntry[] {
  const byPath = new Map(diffFiles.map((f) => [f.filename, f]));
  return files.map((f, index) => ({
    key: `${index}:${f.path}:${f.startLine ?? ''}-${f.endLine ?? ''}`,
    path: f.path,
    file: byPath.get(f.path) ?? null,
    startLine: f.startLine,
    endLine: f.endLine,
  }));
}

/** Whole-file entries for changed files no group mentions, in PR order. */
export function unassignedEntries(
  unassigned: readonly string[],
  diffFiles: readonly DiffFile[],
): GroupEntry[] {
  return groupEntries(
    unassigned.map((path) => ({ path, startLine: null, endLine: null })),
    diffFiles,
  );
}

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@(.*)$/;

/**
 * The rows of `hunks` inside new-file lines `startLine`..`endLine`, as
 * group ranges refer to the new file. A removed line belongs to the new line
 * that follows it, so a deletion just before `startLine` or inside the range
 * is kept with it. Hunks with nothing in range are dropped and the rest get
 * headers that match the rows kept. Without a full range, everything is kept.
 */
export function sliceHunks(
  hunks: readonly DiffHunk[],
  startLine: number | null,
  endLine: number | null,
): DiffHunk[] {
  if (startLine === null || endLine === null) return [...hunks];
  const out: DiffHunk[] = [];
  for (const hunk of hunks) {
    const match = HUNK.exec(hunk.header);
    const newStart = match ? Number(match[1]) : 1;
    const newCount = match ? Number(match[2] ?? 1) : 1;
    // With no new lines, `+c,0` names the line before the change.
    let cursor = newCount === 0 ? newStart + 1 : newStart;
    const rows: DiffRow[] = [];
    for (const row of hunk.rows) {
      const at = row.newNumber ?? cursor;
      if (row.newNumber !== null) cursor = row.newNumber + 1;
      if (at >= startLine && at <= endLine) rows.push(row);
    }
    if (rows.length > 0) {
      out.push({ header: hunkHeader(rows, match?.[3] ?? ''), rows });
    }
  }
  return out;
}

function hunkHeader(rows: readonly DiffRow[], context: string): string {
  const old = rows.filter((r) => r.oldNumber !== null);
  const next = rows.filter((r) => r.newNumber !== null);
  const oldStart = old[0]?.oldNumber ?? 0;
  const newStart = next[0]?.newNumber ?? 0;
  return `@@ -${oldStart},${old.length} +${newStart},${next.length} @@${context}`;
}

/** Added and removed lines in `hunks`, for a ranged card's header. */
export function hunkTotals(hunks: readonly DiffHunk[]): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  for (const hunk of hunks) {
    for (const row of hunk.rows) {
      if (row.type === 'added') additions++;
      else if (row.type === 'removed') deletions++;
    }
  }
  return { additions, deletions };
}

/** The line a new comment on `row` is made on: removed lines are on the old side. */
export function commentTarget(row: DiffRow): { side: DiffSide; line: number } {
  return row.type === 'removed'
    ? { side: 'LEFT', line: row.oldNumber ?? 0 }
    : { side: 'RIGHT', line: row.newNumber ?? 0 };
}

export const lineKey = (side: DiffSide, line: number) => `${side}:${line}`;

/** The keys threads on `row` are filed under; a context line has both sides. */
export function rowKeys(row: DiffRow): string[] {
  const keys: string[] = [];
  if (row.type !== 'added' && row.oldNumber !== null) {
    keys.push(lineKey('LEFT', row.oldNumber));
  }
  if (row.type !== 'removed' && row.newNumber !== null) {
    keys.push(lineKey('RIGHT', row.newNumber));
  }
  return keys;
}

export type PlacedThreads = {
  /** Threads on a line still in the diff, by `lineKey` of their last line. */
  byLine: Map<string, ReviewThread[]>;
  /** Outdated threads, or ones without a line, shown after the diff. */
  other: ReviewThread[];
};

/** File a path's threads under the diff line they end on. */
export function placeThreads(threads: readonly ReviewThread[]): PlacedThreads {
  const byLine = new Map<string, ReviewThread[]>();
  const other: ReviewThread[] = [];
  for (const thread of threads) {
    if (thread.isOutdated || thread.line === null) {
      other.push(thread);
      continue;
    }
    const key = lineKey(thread.side, thread.line);
    const list = byLine.get(key);
    if (list) list.push(thread);
    else byLine.set(key, [thread]);
  }
  return { byLine, other };
}

/**
 * Threads on `rows` (a card's visible rows) and the outdated ones; threads
 * on lines another card shows are left to that card.
 */
export function threadsForRows(
  placed: PlacedThreads,
  rows: readonly DiffRow[],
): Map<DiffRow, ReviewThread[]> {
  const out = new Map<DiffRow, ReviewThread[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    const list: ReviewThread[] = [];
    for (const key of rowKeys(row)) {
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(...(placed.byLine.get(key) ?? []));
    }
    if (list.length > 0) out.set(row, list);
  }
  return out;
}
