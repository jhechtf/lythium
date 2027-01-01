<script lang="ts" module>
  import type {
    CreateReviewCommentRequest,
    DiffFile,
    ReviewThread as Thread,
  } from '@lythium/api/types';
  import type { ApiResult } from '#lib/review/guidedApi.ts';

  /** Files with more changed lines than this start collapsed. */
  export const LARGE_DIFF_LINES = 500;

  /** One column of old and new lines, or old on the left and new on the right. */
  export type DiffLayout = 'unified' | 'split';

  export type DiffCardProps = {
    file: DiffFile;
    /** Whether the diff is shown. Defaults to open, except for large or viewed diffs. */
    open?: boolean;
    /** Whether the reviewer marked this file viewed. */
    viewed?: boolean;
    /** Shows the Viewed checkbox; called when the reviewer ticks or clears it. */
    onviewedchange?: (viewed: boolean) => void;
    /** A Viewed change is still saving, so the checkbox ignores clicks. */
    viewedBusy?: boolean;
    /** Anchor for jumping to this file. */
    id?: string;
    /** How the diff's lines are laid out. Defaults to unified. */
    layout?: DiffLayout;
    /**
     * Review threads on this file. When given, the diff is rendered by Shiki
     * with the threads inline (proof of concept).
     */
    threads?: Thread[];
    /** Starts a thread in the pending review. Without it, lines can't be commented. */
    oncomment?: (
      req: Omit<CreateReviewCommentRequest, 'commitId'>,
    ) => Promise<ApiResult<unknown>>;
    onreply?: (threadId: string, body: string) => Promise<ApiResult<unknown>>;
    /** Edits one of the reviewer's own pending comments. */
    onedit?: (commentId: string, body: string) => Promise<ApiResult<unknown>>;
    /** Deletes one of the reviewer's own pending comments. */
    ondelete?: (commentId: string) => Promise<ApiResult<unknown>>;
  };
</script>

<script lang="ts">
  import DiffLine from '#components/diffLine/diffLine.svelte';
  import FileCardHeader from '#components/fileCardHeader/fileCardHeader.svelte';
  import ReviewThread from '#components/reviewThread/reviewThread.svelte';
  import ShikiHunk from '#components/shikiHunk/shikiHunk.svelte';
  import { highlightRows, rowTokenSlots } from '#lib/highlight/rowTokens.svelte.ts';
  import { placeThreads, threadsForRows } from '#lib/review/guided.ts';
  import { levelRows } from '#lib/review/levelRows.ts';
  import { parsePatch } from '#lib/review/patch.ts';
  import { type SplitCell, splitHunk } from '#lib/review/split.ts';

  let {
    file,
    viewed = false,
    open = $bindable(file.changes <= LARGE_DIFF_LINES && !viewed),
    id,
    onviewedchange,
    viewedBusy = false,
    layout = 'unified',
    threads,
    oncomment,
    onreply,
    onedit,
    ondelete,
  }: DiffCardProps = $props();

  function toggleViewed(event: Event & { currentTarget: HTMLInputElement }) {
    const checked = event.currentTarget.checked;
    onviewedchange?.(checked);
    // Viewing a file folds it away; clearing the mark leaves it as it is.
    if (checked) open = false;
  }

  // Compared as text, so a refreshed `file` with the same patch keeps its rows
  // and isn't highlighted again.
  const patch = $derived(file.patch);
  // Rows only exist while the card is open, so collapsed files cost nothing.
  const hunks = $derived(open ? parsePatch(patch) : []);

  // Rows render as plain text first, then pick up syntax tokens as they load.
  const tokens = $derived(rowTokenSlots(hunks));
  const inline = $derived(threads !== undefined);
  const placed = $derived(placeThreads(threads ?? []));
  // Threads on lines the diff doesn't show, e.g. when GitHub left it out.
  const unplaced = $derived.by(() => {
    const shown = new Set(
      [...threadsForRows(placed, hunks.flatMap((h) => h.rows)).values()].flat(),
    );
    return [...placed.byLine.values()].flat().filter((t) => !shown.has(t));
  });
  $effect(() => {
    // ShikiHunk highlights its own rows.
    if (hunks.length === 0 || inline) return;
    return highlightRows(file.filename, hunks, tokens);
  });

  // Pairs reuse the parsed rows and their indices, so switching layouts keeps
  // the tokens already highlighted.
  const splitRows = $derived(layout === 'split' ? hunks.map(splitHunk) : []);
  const sideRows = $derived({
    old: splitRows.map((pairs) => pairs.map(({ left }) => left?.row ?? null)),
    new: splitRows.map((pairs) => pairs.map(({ right }) => right?.row ?? null)),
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
  One side of the side-by-side layout. Each side scrolls on its own, so a long
  line on one side never pushes the other out of view. Every row is one line
  high and both sides have the same rows, so they stay level.
-->
{#snippet splitSide(side: 'old' | 'new')}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users must be able to scroll long lines -->
  <section class="scroller side {side}" aria-label="{side === 'old' ? 'Old' : 'New'} version of {file.filename}" tabindex="0">
    <div class="lines">
      {#each hunks as hunk, index (index)}
        <!-- The header reads once, on the old side; the new side keeps its band. -->
        <div class="hunk" aria-hidden={side === 'new' || undefined}>
          {side === 'old' ? hunk.header : ''}
        </div>
        {#snippet rows()}
          {#each splitRows[index] as pair, pairIndex (pairIndex)}
            {@const entry: SplitCell | null =
              side === 'old' ? pair.left : pair.right}
            {#if entry}
              <DiffLine
                {...entry.row}
                {side}
                tokens={tokens[index][entry.index].value}
              />
            {:else}
              <div class="blank"></div>
            {/if}
          {/each}
        {/snippet}
        {#if threads && inline}
          <ShikiHunk
            filename={file.filename}
            {index}
            rows={sideRows[side][index]}
            {side}
            {threads}
            {oncomment}
            {onreply}
            {onedit}
            {ondelete}
          >
            {@render rows()}
          </ShikiHunk>
        {:else}
          {@render rows()}
        {/if}
      {/each}
    </div>
  </section>
{/snippet}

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
    >
      {#snippet end()}
        {#if onviewedchange}
          <!-- A checkbox inside the summary is its own activation target, so it
               never opens or closes the card. -->
          <label class="viewed">
            <input
              type="checkbox"
              aria-label="Viewed: {file.filename}"
              checked={viewed}
              aria-disabled={viewedBusy || undefined}
              onclick={(event) => {
                if (viewedBusy) event.preventDefault();
              }}
              onchange={toggleViewed}
            >
            Viewed
          </label>
        {/if}
      {/snippet}
    </FileCardHeader>
  </summary>

  {#if open}
    {#if file.previous_filename}
      <p class="note">Renamed from <code>{file.previous_filename}</code></p>
    {/if}
    {#if hunks.length > 0}
      {#if layout === 'split'}
        <div class="split" {@attach inline && levelRows}>
          {@render splitSide('old')}
          {@render splitSide('new')}
        </div>
      {:else}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users must be able to scroll long lines -->
        <section class="scroller" aria-label={label} tabindex="0">
          <div class="lines">
            {#each hunks as hunk, index (index)}
              <div class="hunk">{hunk.header}</div>
              {#snippet rows()}
                {#each hunk.rows as row, rowIndex (rowIndex)}
                  <DiffLine {...row} tokens={tokens[index][rowIndex].value} />
                {/each}
              {/snippet}
              {#if threads && inline}
                <ShikiHunk
                  filename={file.filename}
                  {index}
                  rows={hunk.rows}
                  {threads}
                  {oncomment}
                  {onreply}
                  {onedit}
                  {ondelete}
                >
                  {@render rows()}
                </ShikiHunk>
              {:else}
                {@render rows()}
              {/if}
            {/each}
          </div>
        </section>
      {/if}
    {:else}
      <p class="note">{emptyMessage}</p>
    {/if}
    {#if unplaced.length > 0}
      <p class="note">Comments on lines not shown here</p>
      {#each unplaced as thread (thread.id)}
        <ReviewThread {thread} {onreply} {onedit} {ondelete} />
      {/each}
    {/if}
    {#if placed.other.length > 0}
      <p class="note">Comments on earlier versions of this file</p>
      {#each placed.other as thread (thread.id)}
        <ReviewThread {thread} {onreply} {onedit} {ondelete} />
      {/each}
    {/if}
  {/if}
</details>

<style>
  @reference "#app.css";

  .diff-card {
    /* Keeps the title's z-index inside the card. */
    isolation: isolate;
    overflow: clip;
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-xl);
    background-color: var(--color-card-token);
    /* Room above the card when jumping to it from the file tree. */
    scroll-margin-top: calc(var(--sticky-offset, 0px) + 16px);
  }

  summary {
    display: block;
    cursor: pointer;
    position: sticky;
    top: var(--sticky-offset, 0px);
    /* Above the rows, whose comment buttons and threads are positioned too. */
    z-index: 2;

    &::-webkit-details-marker {
      display: none;
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: -2px;
      border-radius: var(--radius-xl);
    }
  }

  .viewed {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: --spacing(1.5);
    color: light-dark(var(--color-slate-600), var(--color-zinc-400));
    /* The header around it is monospace; the label uses the app's sans font. */
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    cursor: pointer;

    & input {
      margin: 0;
      accent-color: light-dark(var(--color-blue-600), var(--color-blue-500));
      cursor: inherit;
    }

    & input[aria-disabled] {
      cursor: progress;
    }
  }

  .scroller {
    overflow-x: auto;
    /* Inline threads are as wide as the card, not the longest line. */
    container-type: inline-size;

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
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
    background-color: var(--color-canvas-token);
    color: var(--color-hunk-token);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: var(--text-xs);
    line-height: 17px;
    white-space: pre;
  }

  /* Two equal halves, old on the left. */
  .split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);

    & .hunk {
      /*
       * Same height on both sides, even where the band has no text: the 17px
       * line plus 2px above and below. Pixels, like the DiffLine rows they
       * sit between, so the sides stay level at any root font size.
       */
      box-sizing: border-box;
      min-height: 21px;
      /* Lines up with the code: 44px gutter + 24px marker + 4px code inset. */
      padding-left: 72px;
    }
  }

  .side.new {
    border-left: 1px solid var(--color-card-border-token);
  }

  /* No line on this side; exactly one DiffLine row (17px) high. */
  .blank {
    height: 17px;
    background-color: var(--color-canvas-token);
  }

  .note {
    padding: 12px 16px;
    color: var(--color-muted-token);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
</style>
