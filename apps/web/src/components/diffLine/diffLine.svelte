<script lang="ts" module>
// Geist Mono Regular (Latin subsets ship per unicode-range, loaded on demand).
import '@fontsource/geist-mono/400.css';
import type { ClassValue } from 'svelte/elements';

export type DiffLineType = 'added' | 'removed' | 'context';

export type DiffLineProps = {
	/** Kind of change this row represents; drives the marker and colors. */
	type: DiffLineType;
	/** Line number in the old file. `null`/omitted renders a blank cell. */
	oldNumber?: number | null;
	/** Line number in the new file. `null`/omitted renders a blank cell. */
	newNumber?: number | null;
	/** Source text for the line, rendered as plain text with whitespace preserved. */
	code: string;
	class?: ClassValue;
};

const markers: Record<DiffLineType, string> = {
	added: '+',
	removed: '-',
	context: '',
};
</script>

<script lang="ts">
  let {
    type,
    oldNumber = null,
    newNumber = null,
    code,
    class: className,
  }: DiffLineProps = $props();
</script>

<!--
  Figma "Diff Line" (node 26:112): Type=Added/Removed/Context x Theme=Light/Dark.
  The theme is the inherited `color-scheme` (via `light-dark()`); force it on an
  ancestor. Line numbers are shown exactly as supplied by the caller.
-->
<div class={["diff-line", type, className]} data-type={type}>
  <div class="gutter">
    <span class="number old">{oldNumber ?? ''}</span>
    <span class="number new">{newNumber ?? ''}</span>
  </div>
  <span class="marker">{markers[type]}</span>
  <div class="code">{code}</div>
</div>

<style>
  @reference "#app.css";

  .diff-line {
    --diff-line-bg: light-dark(#ffffff, #161b22);
    --diff-line-fg: light-dark(#24292f, #c9d1d9);
    --diff-line-marker: light-dark(#475569, #8b949e);

    display: flex;
    align-items: center;
    width: 100%;
    background-color: var(--diff-line-bg);
    color: var(--diff-line-fg);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-weight: var(--font-weight-normal);

    &.added {
      --diff-line-bg: light-dark(#e6f4ea, #122d1c);
      --diff-line-fg: light-dark(#137333, #3fb950);
      --diff-line-marker: var(--diff-line-fg);
    }

    &.removed {
      --diff-line-bg: light-dark(#fce8e6, #3a1a1a);
      --diff-line-fg: light-dark(#c5221f, #f85149);
      --diff-line-marker: var(--diff-line-fg);
    }
  }

  /*
   * 76px border-box. Dark draws a 1px #21262d border; light paints the border
   * in the gutter color so both themes keep the same 28 + 4 + 28 number cells
   * inside 8px of horizontal inset.
   */
  .gutter {
    box-sizing: border-box;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    align-self: stretch;
    gap: 4px;
    width: 76px;
    padding: 0 7px;
    overflow: clip;
    border: 1px solid light-dark(#f1f5f9, #21262d);
    background-color: light-dark(#f1f5f9, #0f1115);
    color: light-dark(#94a3b8, #484f58);
    font-size: 12px;
    /* 17px row minus the 1px top/bottom border, so the gutter never grows the row. */
    line-height: 15px;
  }

  .number {
    flex-shrink: 0;
    width: 28px;
    text-align: right;
    white-space: nowrap;
  }

  .marker {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    align-self: stretch;
    width: 24px;
    color: var(--diff-line-marker);
    font-size: 13px;
    /* Figma's "normal" for Geist Mono 13px; pinned so browsers agree on 17px rows. */
    line-height: 17px;
    white-space: pre;
  }

  .code {
    flex: 1 1 0;
    min-width: 0;
    padding: 0 8px 0 4px;
    overflow: clip;
    font-size: 13px;
    line-height: 17px;
    white-space: pre;
  }
</style>
