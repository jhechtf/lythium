const EXTRAS = '[data-comment-slot], .comment-host';

/**
 * Keeps the two halves of a side-by-side diff level. A thread or composer
 * under a line on one side gets the same amount of space under that row on
 * the other side. For `{@attach}` on the element around both sides, whose
 * hunks are `[data-hunk]` with `[data-row]` lines inside.
 */
export function levelRows(root: HTMLElement): () => void {
  let padded: HTMLElement[] = [];

  /** The row's line, or the last thread or composer under it, and their height. */
  function rowEnd(side: string, hunk: string, row: string) {
    const line = root.querySelector<HTMLElement>(
      `.side.${side} [data-hunk="${hunk}"] [data-row="${row}"]`,
    );
    if (!line) return null;
    let end = line;
    let height = 0;
    let next = line.nextElementSibling;
    while (next instanceof HTMLElement && next.matches(EXTRAS)) {
      height += next.getBoundingClientRect().height;
      end = next;
      next = next.nextElementSibling;
    }
    return { end, height };
  }

  function level() {
    for (const element of padded) element.style.marginBottom = '';
    padded = [];
    const rows = new Map<string, [hunk: string, row: string]>();
    for (const extra of root.querySelectorAll<HTMLElement>(EXTRAS)) {
      let line = extra.previousElementSibling;
      while (line?.matches(EXTRAS)) line = line.previousElementSibling;
      const row = (line as HTMLElement | null)?.dataset.row;
      const hunk = extra.closest<HTMLElement>('[data-hunk]')?.dataset.hunk;
      if (row && hunk) rows.set(`${hunk}:${row}`, [hunk, row]);
    }
    const gaps: [end: HTMLElement, gap: number][] = [];
    for (const [hunk, row] of rows.values()) {
      const left = rowEnd('old', hunk, row);
      const right = rowEnd('new', hunk, row);
      if (!left || !right || left.height === right.height) continue;
      const short = left.height < right.height ? left : right;
      gaps.push([short.end, Math.abs(left.height - right.height)]);
    }
    // Measure everything before writing, so the page is laid out once.
    for (const [end, gap] of gaps) {
      end.style.marginBottom = `${gap}px`;
      padded.push(end);
    }
  }

  const resize = new ResizeObserver(level);
  const watch = () => {
    resize.disconnect();
    for (const extra of root.querySelectorAll(EXTRAS)) resize.observe(extra);
    level();
  };
  const mutation = new MutationObserver(watch);
  mutation.observe(root, { childList: true, subtree: true });
  watch();

  return () => {
    mutation.disconnect();
    resize.disconnect();
  };
}
