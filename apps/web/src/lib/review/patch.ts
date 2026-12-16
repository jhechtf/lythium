import type { DiffLineType } from '#components/diffLine/diffLine.svelte';

export type DiffRow = {
  type: DiffLineType;
  /** Line number in the old file; null for added lines. */
  oldNumber: number | null;
  /** Line number in the new file; null for removed lines. */
  newNumber: number | null;
  code: string;
};

export type DiffHunk = {
  /** The `@@ -a,b +c,d @@ context` line, as GitHub sent it. */
  header: string;
  rows: DiffRow[];
};

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Parse the `patch` GitHub returns for one file (hunks only, no `---`/`+++`
 * file headers) into rows ready for `<DiffLine>`. The counts in each hunk
 * header decide where it ends, so source text that looks like diff syntax
 * stays inside its hunk.
 */
export function parsePatch(patch: string | undefined): DiffHunk[] {
  if (!patch) return [];

  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;
  let oldNumber = 0;
  let newNumber = 0;
  let oldLeft = 0;
  let newLeft = 0;

  for (const raw of patch.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;

    if (!current || (oldLeft <= 0 && newLeft <= 0)) {
      const match = HUNK.exec(line);
      // Anything else between hunks is "\ No newline at end of file" or a
      // trailing blank line.
      if (!match) continue;
      oldNumber = Number(match[1]);
      oldLeft = Number(match[2] ?? 1);
      newNumber = Number(match[3]);
      newLeft = Number(match[4] ?? 1);
      current = { header: line, rows: [] };
      hunks.push(current);
      continue;
    }

    const code = line.slice(1);
    switch (line[0]) {
      case '+':
        current.rows.push({
          type: 'added',
          oldNumber: null,
          newNumber: newNumber++,
          code,
        });
        newLeft--;
        break;
      case '-':
        current.rows.push({
          type: 'removed',
          oldNumber: oldNumber++,
          newNumber: null,
          code,
        });
        oldLeft--;
        break;
      case '\\':
        // "\ No newline at end of file" describes the line above it.
        break;
      default:
        current.rows.push({
          type: 'context',
          oldNumber: oldNumber++,
          newNumber: newNumber++,
          code,
        });
        oldLeft--;
        newLeft--;
    }
  }

  return hunks;
}
