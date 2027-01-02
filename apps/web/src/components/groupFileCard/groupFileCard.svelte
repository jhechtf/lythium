<script lang="ts" module>
  import type {
    CreateReviewCommentRequest,
    ReviewThread as Thread,
  } from '@lythium/api/types';
  import { LARGE_DIFF_LINES } from '#components/diffCard/diffCard.svelte';
  import type { GroupEntry } from '#lib/review/guided.ts';
  import type { ApiResult } from '#lib/review/guidedApi.ts';

  export type GroupFileCardProps = {
    entry: GroupEntry;
    /** Every thread on the entry's file. */
    threads?: Thread[];
    /** Show outdated threads after the diff (once per file in a group). */
    showOutdated?: boolean;
    /** Starts a thread in the pending review. Without it, lines can't be commented. */
    oncomment?: (
      req: Omit<CreateReviewCommentRequest, 'commitId'>,
    ) => Promise<ApiResult<unknown>>;
    onreply?: (threadId: string, body: string) => Promise<ApiResult<unknown>>;
    /** Edits one of the reviewer's own pending comments. */
    onedit?: (commentId: string, body: string) => Promise<ApiResult<unknown>>;
    /** Deletes one of the reviewer's own pending comments. */
    ondelete?: (commentId: string) => Promise<ApiResult<unknown>>;
    /** Anchor for jumping to this card. */
    id?: string;
    /** Whether the reviewer marked this card viewed. */
    viewed?: boolean;
    /** Shows the Viewed checkbox; called when the reviewer ticks or clears it. */
    onviewedchange?: (viewed: boolean) => void;
  };

  export { LARGE_DIFF_LINES };
</script>

<script lang="ts">
  import type { DiffSide } from '@lythium/api/types';
  import { untrack } from 'svelte';
  import CommentInput from '#components/commentInput/commentInput.svelte';
  import DiffLine from '#components/diffLine/diffLine.svelte';
  import FileCardHeader from '#components/fileCardHeader/fileCardHeader.svelte';
  import ReviewThread from '#components/reviewThread/reviewThread.svelte';
  import { highlightRows, rowTokenSlots } from '#lib/highlight/rowTokens.svelte.ts';
  import {
    commentTarget,
    hunkTotals,
    lineKey,
    placeThreads,
    sliceHunks,
    threadsForRows,
  } from '#lib/review/guided.ts';
  import { parsePatch } from '#lib/review/patch.ts';

  let {
    entry,
    threads = [],
    showOutdated = true,
    oncomment,
    onreply,
    onedit,
    ondelete,
    id,
    viewed = false,
    onviewedchange,
  }: GroupFileCardProps = $props();

  const ranged = $derived(entry.startLine !== null && entry.endLine !== null);
  let open = $state(
    untrack(() => !viewed && (entry.file?.changes ?? 0) <= LARGE_DIFF_LINES),
  );

  // Marking the card viewed folds it away and clearing the mark opens it, even
  // a large diff, whether the checkbox or the group's mark changed it. Opening
  // or closing by hand leaves the mark alone.
  let shownViewed = untrack(() => viewed);
  $effect.pre(() => {
    if (viewed === shownViewed) return;
    shownViewed = viewed;
    open = !viewed;
  });

  // One parse serves both the header totals (ranged, even while collapsed)
  // and the rows (open). A collapsed whole-file card parses nothing.
  const sliced = $derived(
    (open || ranged) && entry.file
      ? sliceHunks(parsePatch(entry.file.patch), entry.startLine, entry.endLine)
      : [],
  );
  const hunks = $derived(open ? sliced : []);
  const totals = $derived(
    ranged
      ? hunkTotals(sliced)
      : { additions: entry.file?.additions ?? 0, deletions: entry.file?.deletions ?? 0 },
  );

  const placed = $derived(placeThreads(threads));
  const byRow = $derived(threadsForRows(placed, hunks.flatMap((h) => h.rows)));

  // Same highlighter as DiffCard; rows stay plain text until (and unless) it loads.
  const tokens = $derived(rowTokenSlots(hunks));
  $effect(() => {
    if (hunks.length === 0 || !entry.file) return;
    return highlightRows(entry.file.filename, hunks, tokens);
  });

  /** The line a new comment goes on, while its composer is open. */
  let target = $state<{ side: DiffSide; line: number } | null>(null);
  let draft = $state('');
  let saving = $state(false);
  let failure = $state<string | null>(null);

  function pick(side: DiffSide, line: number) {
    if (target && lineKey(target.side, target.line) === lineKey(side, line)) {
      target = null;
      return;
    }
    target = { side, line };
    failure = null;
  }

  async function submit(body: string) {
    if (!oncomment || !target || saving) return;
    saving = true;
    failure = null;
    const result = await oncomment({
      path: entry.path,
      line: target.line,
      side: target.side,
      body,
    });
    saving = false;
    if (result.ok) {
      draft = '';
      target = null;
    } else {
      failure = result.error.message;
    }
  }

  const sideName = (side: DiffSide) => (side === 'LEFT' ? 'old' : 'new');
</script>

<!--
  Figma "file-card" in the guided review (node 13:4): File Card Header over
  Diff Lines, with inline threads and a Comment Input under the picked line.
  A ranged entry only shows the new-file lines its group covers.
-->
<details class="group-file-card" {id} bind:open>
  <summary>
    <FileCardHeader
      filename={entry.path}
      additions={totals.additions}
      deletions={totals.deletions}
    >
      {#snippet end()}
        {#if onviewedchange}
          <!-- A checkbox inside the summary is its own activation target, so it
               never opens or closes the card. -->
          <label class="viewed">
            <input
              type="checkbox"
              aria-label="Viewed: {entry.path}{ranged ? ` lines ${entry.startLine}–${entry.endLine}` : ''}"
              checked={viewed}
              onchange={(event) => onviewedchange(event.currentTarget.checked)}
            >
            Viewed
          </label>
        {/if}
      {/snippet}
    </FileCardHeader>
  </summary>

  {#if ranged}
    <p class="note">Lines {entry.startLine}–{entry.endLine} of the new file</p>
  {/if}
  {#if !entry.file}
    <p class="note">This file isn't in the pull request's current diff.</p>
  {:else if open}
    {#if entry.file.previous_filename}
      <p class="note">Renamed from <code>{entry.file.previous_filename}</code></p>
    {/if}
    {#if hunks.length > 0}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users must be able to scroll long lines -->
      <section class="scroller" aria-label="Diff of {entry.path}" tabindex="0">
        <div class="lines">
          {#each hunks as hunk, index (index)}
            <div class="hunk">{hunk.header}</div>
            {#each hunk.rows as row, rowIndex (rowIndex)}
              {@const at = commentTarget(row)}
              <div class="row">
                <DiffLine {...row} tokens={tokens[index][rowIndex].value} />
                {#if oncomment}
                  <button
                    type="button"
                    class="custom add"
                    aria-label="Comment on {sideName(at.side)} line {at.line}"
                    aria-expanded={target?.side === at.side && target.line === at.line}
                    onclick={() => pick(at.side, at.line)}
                  >+</button>
                {/if}
              </div>
              {#each byRow.get(row) ?? [] as thread (thread.id)}
                <div class="inline"><ReviewThread {thread} {onreply} {onedit} {ondelete} /></div>
              {/each}
              {#if target && target.side === at.side && target.line === at.line}
                <div class="inline composer">
                  <CommentInput
                    bind:value={draft}
                    label="Comment on {sideName(at.side)} line {at.line}"
                    hint="Saved to your pending review until you finish it"
                    submitLabel={saving ? 'Saving…' : 'Add comment'}
                    disabled={saving}
                    onsubmit={submit}
                  />
                  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
                </div>
              {/if}
            {/each}
          {/each}
        </div>
      </section>
    {:else}
      <p class="note">
        {ranged
          ? 'No changed lines in this range of the diff.'
          : entry.file.changes === 0
            ? 'No text changes to show. The file may be binary or empty.'
            : 'GitHub did not include this diff, usually because it is too large.'}
      </p>
    {/if}
    {#if showOutdated && placed.other.length > 0}
      <div class="outdated">
        <p class="note">Comments on earlier versions of this file</p>
        {#each placed.other as thread (thread.id)}
          <ReviewThread {thread} {onreply} {onedit} {ondelete} />
        {/each}
      </div>
    {/if}
  {/if}
</details>

<style>
  @reference "#app.css";

  .group-file-card {
    /* Keeps the header's z-index inside the card. */
    isolation: isolate;
    overflow: clip;
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-xl);
    background-color: var(--color-card-token);
    scroll-margin-top: calc(var(--sticky-top, 0px) + --spacing(4));
  }

  /*
   * Sticks below the page's title row like DiffCard's, so the Viewed checkbox
   * stays in reach partway down a long diff.
   */
  summary {
    display: block;
    cursor: pointer;
    position: sticky;
    top: var(--sticky-top, 0px);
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

  /* Same as the Viewed checkbox in the all-files view's DiffCard. */
  .viewed {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: --spacing(1.5);
    color: var(--color-muted-token);
    /* The header around it is monospace; the label uses the app's sans font. */
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    cursor: pointer;

    & input {
      margin: 0;
      accent-color: var(--color-focus-token);
      cursor: inherit;
    }
  }

  .scroller {
    overflow-x: auto;
    /* Threads and the composer are as wide as the card, not the longest line. */
    container-type: inline-size;

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: -2px;
    }
  }

  .lines {
    width: max-content;
    min-width: 100%;
  }

  /* Line height matches the diff rows; the left padding clears both gutters. */
  .hunk {
    padding: 2px --spacing(2) 2px --spacing(26);
    background-color: var(--color-canvas-token);
    color: var(--color-hunk-token);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: var(--text-xs);
    line-height: 17px;
    white-space: pre;
  }

  .row {
    position: relative;
  }

  /* Sits over the start of the gutter, one row tall; shown on hover or keyboard focus. */
  .add {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: --spacing(4);
    height: 17px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background-color: var(--color-focus-token);
    color: var(--color-white);
    font-size: var(--text-sm);
    font-weight: var(--font-weight-bold);
    line-height: 1;
    opacity: 0;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--color-on-card-token);
      outline-offset: 1px;
    }
  }

  .row:is(:hover, :focus-within) .add,
  .row .add[aria-expanded='true'] {
    opacity: 1;
  }

  .inline {
    position: sticky;
    left: 0;
    box-sizing: border-box;
    width: 100cqi;
    font-family: Geist, ui-sans-serif, system-ui, sans-serif;
    white-space: normal;
  }

  .composer {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
    padding: --spacing(4);
    background-color: var(--color-card-token);
  }

  .note {
    padding: --spacing(3) --spacing(4);
    color: var(--color-muted-token);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }

  .error {
    color: var(--color-danger-token);
    font-size: var(--text-sm);
  }
</style>
