<script lang="ts" module>
  import type { DiffFile } from '@lythium/api/types';

  /** Files with more changed lines than this start collapsed. */
  export const LARGE_DIFF_LINES = 500;

  export type DiffCardProps = {
    file: DiffFile;
    /** Whether the diff is shown. Defaults to open, except for large diffs. */
    open?: boolean;
    /** Anchor for jumping to this file. */
    id?: string;
  };
</script>

<script lang="ts">
  import DiffLine from '#components/diffLine/diffLine.svelte';
  import FileCardHeader from '#components/fileCardHeader/fileCardHeader.svelte';
  import type { DiffToken } from '#lib/highlight/tokens.ts';
  import { parsePatch } from '#lib/review/patch.ts';

  let {
    file,
    open = $bindable(file.changes <= LARGE_DIFF_LINES),
    id,
  }: DiffCardProps = $props();

  // Rows only exist while the card is open, so collapsed files cost nothing.
  const hunks = $derived(open ? parsePatch(file.patch) : []);

  /** One row's syntax tokens; each row updates on its own as they arrive. */
  class RowTokens {
    value = $state.raw<DiffToken[] | undefined>();
  }

  // Rows render as plain text first. Once Shiki and the file's grammar have
  // loaded, tokens replace them a window of rows at a time, so no single
  // update re-renders the whole file. Unknown types and failures stay plain.
  const tokens = $derived(
    hunks.map((hunk) => hunk.rows.map(() => new RowTokens())),
  );

  $effect(() => {
    if (hunks.length === 0) return;
    const filename = file.filename;
    const current = hunks;
    const slots = tokens;
    const controller = new AbortController();
    import('#lib/highlight/highlighter.ts')
      .then(({ getDiffHighlighter }) => getDiffHighlighter())
      .then((highlighter) =>
        highlighter.highlight(filename, current, {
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
  });

  const label = $derived(`Diff of ${file.filename}`);

  const emptyMessage = $derived(
    file.changes === 0 && file.status === 'renamed'
      ? 'File renamed without changes.'
      : file.changes === 0
        ? 'No text changes to show. The file may be binary or empty.'
        : 'GitHub did not include this diff, usually because it is too large.',
  );
</script>

<!--
  Figma file card (node 21:697 dark, in 21:459; light in 21:4): File Card Header
  over Diff Lines. The theme follows the inherited `color-scheme`.
-->
<details class="diff-card" {id} bind:open>
  <summary>
    <FileCardHeader
      filename={file.filename}
      additions={file.additions}
      deletions={file.deletions}
    />
  </summary>

  {#if open}
    {#if file.previous_filename}
      <p class="note">Renamed from <code>{file.previous_filename}</code></p>
    {/if}
    {#if hunks.length > 0}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users must be able to scroll long lines -->
      <section class="scroller" aria-label={label} tabindex="0">
        <div class="lines">
          {#each hunks as hunk, index (index)}
            <div class="hunk">{hunk.header}</div>
            {#each hunk.rows as row, rowIndex (rowIndex)}
              <DiffLine {...row} tokens={tokens[index][rowIndex].value} />
            {/each}
          {/each}
        </div>
      </section>
    {:else}
      <p class="note">{emptyMessage}</p>
    {/if}
  {/if}
</details>

<style>
  .diff-card {
    overflow: clip;
    border: 1px solid light-dark(#e2e8f0, #21262d);
    border-radius: 12px;
    background-color: light-dark(#ffffff, #1a1d24);
    /* Room above the card when jumping to it from the file tree. */
    scroll-margin-top: 16px;
  }

  summary {
    display: block;
    cursor: pointer;
    position: sticky;
    top: 0;

    &::-webkit-details-marker {
      display: none;
    }

    &:focus-visible {
      outline: 2px solid light-dark(#2563eb, #1f6feb);
      outline-offset: -2px;
      border-radius: 12px;
    }
  }

  .scroller {
    overflow-x: auto;

    &:focus-visible {
      outline: 2px solid light-dark(#2563eb, #1f6feb);
      outline-offset: -2px;
    }
  }

  /* As wide as the longest line, so every row's background spans the scroll area. */
  .lines {
    width: max-content;
    min-width: 100%;
  }

  .hunk {
    padding: 2px 8px 2px 104px;
    background-color: light-dark(#f8fafc, #0f1115);
    color: light-dark(#64748b, #8b949e);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 17px;
    white-space: pre;
  }

  .note {
    padding: 12px 16px;
    color: light-dark(#475569, #8b949e);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
</style>
