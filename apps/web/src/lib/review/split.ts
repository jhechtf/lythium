import type { DiffHunk, DiffRow } from '#lib/review/patch.ts';

/** One side of a side-by-side row, keeping where it came from in the hunk. */
export type SplitCell = {
  row: DiffRow;
  /** Index of `row` in its hunk's `rows`, for looking up its syntax tokens. */
  index: number;
};

/** A side-by-side row: old file on the left, new file on the right. */
export type SplitRow = {
  /** Null when the new file has a line the old one has no counterpart for. */
  left: SplitCell | null;
  /** Null when the old file has a line the new one has no counterpart for. */
  right: SplitCell | null;
};

/**
 * Lines up one hunk's rows for a side-by-side diff. Context rows show on both
 * sides. Each run of changes between context rows pairs its removals with its
 * additions in order; the longer side gets blanks opposite its extra lines.
 * Runs never pair across context rows or hunks.
 */
export function splitHunk(hunk: DiffHunk): SplitRow[] {
  const out: SplitRow[] = [];
  let removed: SplitCell[] = [];
  let added: SplitCell[] = [];

  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      out.push({ left: removed[i] ?? null, right: added[i] ?? null });
    }
    removed = [];
    added = [];
  };

  hunk.rows.forEach((row, index) => {
    if (row.type === 'removed') removed.push({ row, index });
    else if (row.type === 'added') added.push({ row, index });
    else {
      flush();
      out.push({ left: { row, index }, right: { row, index } });
    }
  });
  flush();

  return out;
}
