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
    /** Anchor for jumping to this card. */
    id?: string;
  };

  export { LARGE_DIFF_LINES };
</script>

<script lang="ts">
  import type { DiffSide } from '@lythium/api/types';
  import CommentInput from '#components/commentInput/commentInput.svelte';
  import DiffLine from '#components/diffLine/diffLine.svelte';
  import FileCardHeader from '#components/fileCardHeader/fileCardHeader.svelte';
  import ReviewThread from '#components/reviewThread/reviewThread.svelte';
  import type { DiffToken } from '#lib/highlight/tokens.ts';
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
    id,
  }: GroupFileCardProps = $props();

  const ranged = $derived(entry.startLine !== null && entry.endLine !== null);
  let open = $state((() => (entry.file?.changes ?? 0) <= LARGE_DIFF_LINES)());

  const hunks = $derived(
    open && entry.file
      ? sliceHunks(parsePatch(entry.file.patch), entry.startLine, entry.endLine)
      : [],
  );
  const totals = $derived(
    ranged
      ? hunkTotals(sliceHunks(parsePatch(entry.file?.patch), entry.startLine, entry.endLine))
      : { additions: entry.file?.additions ?? 0, deletions: entry.file?.deletions ?? 0 },
  );

  const placed = $derived(placeThreads(threads));
  const byRow = $derived(threadsForRows(placed, hunks.flatMap((h) => h.rows)));

  /** One row's syntax tokens, filled in by the shared highlighter. */
  class RowTokens {
    value = $state.raw<DiffToken[] | undefined>();
  }
  const tokens = $derived(hunks.map((hunk) => hunk.rows.map(() => new RowTokens())));

  // Same highlighter as DiffCard; rows stay plain text until (and unless) it loads.
  $effect(() => {
    if (hunks.length === 0 || !entry.file) return;
    const filename = entry.file.filename;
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
    />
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
                <div class="inline"><ReviewThread {thread} {onreply} /></div>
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
          <ReviewThread {thread} {onreply} />
        {/each}
      </div>
    {/if}
  {/if}
</details>

<style>
  .group-file-card {
    overflow: clip;
    border: 1px solid light-dark(#e2e8f0, #21262d);
    border-radius: 12px;
    background-color: light-dark(#ffffff, #1a1d24);
    scroll-margin-top: 16px;
  }

  summary {
    display: block;
    cursor: pointer;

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
    /* Threads and the composer are as wide as the card, not the longest line. */
    container-type: inline-size;

    &:focus-visible {
      outline: 2px solid light-dark(#2563eb, #1f6feb);
      outline-offset: -2px;
    }
  }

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

  .row {
    position: relative;
  }

  /* Sits over the start of the gutter; shown on hover or keyboard focus. */
  .add {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 17px;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background-color: light-dark(#2563eb, #1f6feb);
    color: #ffffff;
    font-size: 13px;
    font-weight: var(--font-weight-bold);
    line-height: 1;
    opacity: 0;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid light-dark(#0f172a, #c9d1d9);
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
    gap: 8px;
    padding: 16px;
    background-color: light-dark(#ffffff, #1a1d24);
  }

  .note {
    padding: 12px 16px;
    color: light-dark(#475569, #8b949e);
    font-size: 13px;
    overflow-wrap: anywhere;
  }

  .error {
    color: light-dark(#b91c1c, #f85149);
    font-size: 13px;
  }
</style>
