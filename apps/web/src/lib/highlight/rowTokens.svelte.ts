import type { DiffToken } from '#lib/highlight/tokens.ts';
import type { DiffHunk } from '#lib/review/patch.ts';

/** One row's syntax tokens; each row updates on its own as they arrive. */
export class RowTokens {
  value = $state.raw<DiffToken[] | undefined>();
}

/** An empty token slot for every row of `hunks`, so rows start as plain text. */
export function rowTokenSlots(hunks: readonly DiffHunk[]): RowTokens[][] {
  return hunks.map((hunk) => hunk.rows.map(() => new RowTokens()));
}

/**
 * Fills `slots` with tokens for `hunks` once Shiki and the file's grammar have
 * loaded, a window of rows at a time, so no single update re-renders the whole
 * file. Unknown types and failures stay plain. Returns a cleanup that stops
 * highlighting, for an `$effect` to return.
 */
export function highlightRows(
  filename: string,
  hunks: DiffHunk[],
  slots: RowTokens[][],
): () => void {
  const controller = new AbortController();
  import('#lib/highlight/highlighter.ts')
    .then(({ getDiffHighlighter }) => getDiffHighlighter())
    .then((highlighter) =>
      highlighter.highlight(filename, hunks, {
        signal: controller.signal,
        onRows: (hunk, firstRow, rows) => {
          rows.forEach((row, i) => {
            slots[hunk][firstRow + i].value = row;
          });
        },
      }),
    )
    .catch(() => {
      // Leave the diff as plain text.
    });
  return () => controller.abort();
}
