import type { DiffSide, ReviewThread } from '@lythium/api/types';
import type { ShikiTransformer } from 'shiki/core';
import {
  commentTarget,
  placeThreads,
  threadsForRows,
} from '#lib/review/guided.ts';
import type { DiffRow } from '#lib/review/patch.ts';

const sideOf = (side?: 'old' | 'new'): DiffSide | undefined =>
  side && (side === 'old' ? 'LEFT' : 'RIGHT');

/** The threads shown under each row, given one half of a split diff or all of it. */
export function threadsByRow(
  rows: readonly (DiffRow | null)[],
  threads: readonly ReviewThread[],
  side?: 'old' | 'new',
): Map<DiffRow, ReviewThread[]> {
  const only = sideOf(side);
  return threadsForRows(
    placeThreads(only ? threads.filter((t) => t.side === only) : threads),
    rows.filter((row) => row !== null),
  );
}

/**
 * Proof of concept: marks up a hunk's rows so review comments can sit inline
 * in Shiki's own HTML. The highlighted code must be the rows joined with '\n',
 * without diff markers.
 *
 * With `side`, the rows are one half of a side-by-side diff: null rows are
 * blanks, and only that side's positions and threads are used.
 *
 * - Every line gets `data-comment-side` and `data-comment-line`, the position
 *   GitHub expects for a comment on it, and a "+" button to start one.
 * - A line with threads is followed by an empty `[data-comment-slot]` naming
 *   the thread ids. The caller mounts the threads there, so comment text never
 *   goes through this HTML.
 */
export function commentTransformer(
  rows: readonly (DiffRow | null)[],
  threads: readonly ReviewThread[] = [],
  side?: 'old' | 'new',
): ShikiTransformer {
  const only = sideOf(side);
  const byRow = threadsByRow(rows, threads, side);
  const targetOf = (row: DiffRow) =>
    only
      ? {
          side: only,
          line: (only === 'LEFT' ? row.oldNumber : row.newNumber) ?? 0,
        }
      : commentTarget(row);

  return {
    name: 'lythium:comments',
    line(node, number) {
      const row = rows[number - 1];
      node.properties['data-row'] = String(number - 1);
      if (!row) {
        this.addClassToHast(node, 'blank');
        return;
      }
      const { side, line } = targetOf(row);
      this.addClassToHast(node, ['diff', row.type]);
      node.properties['data-comment-side'] = side;
      node.properties['data-comment-line'] = String(line);
      node.children.unshift({
        type: 'element',
        tagName: 'button',
        properties: {
          type: 'button',
          class: 'comment-add',
          'aria-label': `Comment on ${side === 'LEFT' ? 'old' : 'new'} line ${line}`,
        },
        // The "+" comes from CSS, so copying code doesn't pick it up.
        children: [],
      });
      // Line numbers are attributes for the same reason.
      node.children.unshift({
        type: 'element',
        tagName: 'span',
        properties: {
          class: 'comment-gutter',
          'data-old': String(row.oldNumber ?? ''),
          'data-new': String(row.newNumber ?? ''),
        },
        children: [],
      });
    },
    code(node) {
      // `this.lines` is in row order; slots go between lines, not inside them.
      for (const [index, row] of rows.entries()) {
        const found = row && byRow.get(row);
        if (!found) continue;
        const at = node.children.indexOf(this.lines[index]);
        if (at === -1) continue;
        node.children.splice(at + 1, 0, {
          type: 'element',
          tagName: 'span',
          properties: {
            'data-comment-slot': found.map((thread) => thread.id).join(' '),
          },
          children: [],
        });
      }
    },
  };
}

/**
 * The position to comment on for a line marked by `commentTransformer`, e.g.
 * `event.target.closest('[data-comment-line]')` in a click handler.
 */
export function readCommentTarget(
  element: Pick<HTMLElement, 'dataset'>,
): ReturnType<typeof commentTarget> | null {
  const { commentSide: side, commentLine } = element.dataset;
  const line = Number(commentLine);
  if (side !== 'LEFT' && side !== 'RIGHT') return null;
  return Number.isInteger(line) && line > 0 ? { side, line } : null;
}
