<script lang="ts" module>
// Geist Mono Regular (Latin subsets ship per unicode-range, loaded on demand).
import '@fontsource/geist-mono/400.css';
import type { ClassValue } from 'svelte/elements';
import type { DiffToken } from '#lib/highlight/tokens.ts';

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
	/**
	 * Syntax-highlighted runs of `code`. When given, they are shown instead of
	 * `code`; their text is still rendered as text, never as HTML.
	 */
	tokens?: DiffToken[] | null;
	/**
	 * Shows the row as one side of a side-by-side diff: only that file's line
	 * number, in a narrower gutter. Omitted shows both numbers.
	 */
	side?: 'old' | 'new' | null;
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
    tokens = null,
    side = null,
    class: className,
  }: DiffLineProps = $props();

  // The number on this row's own side, as GitHub positions comments.
  const line = $derived(
    side === 'old' || (!side && type === 'removed') ? oldNumber : newNumber,
  );
</script>

<!--
  Figma "Diff Line" (node 26:112): Type=Added/Removed/Context x Theme=Light/Dark.
  The theme is the inherited `color-scheme` (via `light-dark()`); force it on an
  ancestor. Line numbers are shown exactly as supplied by the caller.
-->
<div class={["diff-line", type, className]} data-type={type} data-line={line ?? undefined}>
  <div class="gutter" class:single={side}>
    {#if side !== 'new'}<span class="number old">{oldNumber ?? ''}</span>{/if}
    {#if side !== 'old'}<span class="number new">{newNumber ?? ''}</span>{/if}
  </div>
  <span class="marker">{markers[type]}</span>
  <!-- One line, so no template whitespace lands inside the `pre` cell. -->
  <div class="code">{#if tokens}{#each tokens as token, index (index)}<span class="token" class:italic={token.italic} class:bold={token.bold} class:underline={token.underline} style:--token-light={token.light} style:--token-dark={token.dark}>{token.content}</span>{/each}{:else}{code}{/if}</div>
</div>

<style>
  @reference "#app.css";

  /* Keep the row colors in step with `rowPalette` in #lib/highlight/palette.ts. */
  .diff-line {
    --diff-line-bg: var(--color-thread-token);
    --diff-line-fg: light-dark(#24292f, #c9d1d9);
    --diff-line-marker: var(--color-muted-token);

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
    color: var(--color-subdued-token);
    font-size: var(--text-xs);
    /* 17px row minus the 1px top/bottom border, so the gutter never grows the row. */
    line-height: 15px;

    /*
     * One 28px number cell inside the same 8px inset. Pixels, like the rest
     * of the gutter, so the hunk band's 72px offset in DiffCard still lines up.
     */
    &.single {
      width: 44px;
    }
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
    font-size: var(--text-ui);
    /* Figma's "normal" for Geist Mono 13px; pinned so browsers agree on 17px rows. */
    line-height: 17px;
    white-space: pre;
  }

  .code {
    flex: 1 1 0;
    min-width: 0;
    padding: 0 8px 0 4px;
    overflow: clip;
    font-size: var(--text-ui);
    line-height: 17px;
    white-space: pre;
  }

  /* Token colors are checked for 4.5:1 against this row before they get here. */
  .token {
    color: light-dark(var(--token-light), var(--token-dark));

    &.italic {
      font-style: italic;
    }

    &.bold {
      font-weight: var(--font-weight-bold);
    }

    &.underline {
      text-decoration: underline;
    }
  }
</style>
