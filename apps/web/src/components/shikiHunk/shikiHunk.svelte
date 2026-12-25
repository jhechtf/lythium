<script lang="ts" module>
  import type {
    CreateReviewCommentRequest,
    ReviewThread as Thread,
  } from '@lythium/api/types';
  import type { Snippet } from 'svelte';
  import type { ApiResult } from '#lib/review/guidedApi.ts';
  import type { DiffRow } from '#lib/review/patch.ts';

  export type ShikiHunkProps = {
    filename: string;
    /** The hunk's position in the file, for lining up both sides. */
    index: number;
    /** The hunk's rows; null is a blank opposite a line on the other side. */
    rows: (DiffRow | null)[];
    /** Which half of a side-by-side diff this is. Omitted for unified. */
    side?: 'old' | 'new';
    /** Every thread on the file; the ones on these rows are shown. */
    threads: Thread[];
    /** Starts a thread in the pending review. Without it, lines can't be commented. */
    oncomment?: (
      req: Omit<CreateReviewCommentRequest, 'commitId'>,
    ) => Promise<ApiResult<unknown>>;
    onreply?: (threadId: string, body: string) => Promise<ApiResult<unknown>>;
    /** Shown until Shiki has loaded, and if it fails to. */
    children: Snippet;
  };
</script>

<script lang="ts">
  import { mount, onDestroy, unmount, untrack } from 'svelte';
  import { on } from 'svelte/events';
  import Button from '#components/button/button.svelte';
  import ReviewThread from '#components/reviewThread/reviewThread.svelte';
  import {
    commentTransformer,
    readCommentTarget,
    threadsByRow,
  } from '#lib/highlight/commentTransformer.ts';
  import InlineComposer from './inlineComposer.svelte';

  let { filename, index, rows, side, threads, oncomment, onreply, children }: ShikiHunkProps =
    $props();

  let html = $state<string | null>(null);
  /** The rows `html` shows; behind `rows` until the next render is done. */
  let htmlRows: (DiffRow | null)[] | null = null;
  let root: HTMLElement | undefined = $state();
  let failed = $state(false);
  let attempt = $state(0);

  type Composer = {
    target: NonNullable<ReturnType<typeof readCommentTarget>>;
    host: HTMLElement;
    app: object;
    saving: boolean;
  };
  let composer: Composer | null = null;
  let refocus = false;

  // Which threads sit under which row. Replies, and threads elsewhere in the
  // file, leave it unchanged, so they don't run Shiki again.
  const placement = $derived.by(() => {
    const byRow = threadsByRow(rows, threads, side);
    return rows
      .map((row) => (row && byRow.get(row)?.map((t) => t.id).join(' ')) ?? '')
      .join('\n');
  });

  $effect(() => {
    let current = true;
    void placement;
    void attempt;
    const name = filename;
    const lines = rows;
    const half = side;
    const transformers = [
      commentTransformer(lines, untrack(() => threads), half),
    ];
    import('#lib/highlight/highlighter.ts')
      .then(({ getDiffHighlighter }) => getDiffHighlighter())
      .then((highlighter) => highlighter.renderRows(name, lines, transformers))
      .then((result) => {
        if (!current) return;
        // The redraw takes the open composer out of the page and back in.
        refocus = composer?.host.contains(document.activeElement) ?? false;
        html = result;
        htmlRows = lines;
        failed = false;
      })
      .catch(() => {
        if (!current) return;
        // Back to the plain rows, saying that the comments are missing.
        html = null;
        failed = true;
      });
    return () => {
      current = false;
    };
  });

  function closeComposer() {
    if (!composer) return;
    void unmount(composer.app);
    composer.host.remove();
    composer = null;
  }
  onDestroy(closeComposer);

  /** Puts a composer's host under its line, after any threads there. */
  function placeHost(line: Element, host: HTMLElement) {
    const slot = line.nextElementSibling;
    (slot?.matches('[data-comment-slot]') ? slot : line).after(host);
  }

  /** Mounts threads into the transformer's slots, and composers on demand. */
  function comments(root: HTMLElement) {
    const threadMounts = [
      ...root.querySelectorAll<HTMLElement>('[data-comment-slot]'),
    ].flatMap((slot) =>
      (slot.dataset.commentSlot ?? '').split(' ').map((id) => {
        const initial = threads.find((t) => t.id === id);
        if (!initial) return null;
        return mount(ReviewThread, {
          target: slot,
          props: {
            get thread() {
              return threads.find((t) => t.id === id) ?? initial;
            },
            get onreply() {
              return onreply;
            },
          },
        });
      }),
    );

    // Carry an open composer, and its draft, over from the last render.
    if (composer) {
      const { side, line } = composer.target;
      const marked = root.querySelector(
        `[data-comment-side="${side}"][data-comment-line="${line}"]`,
      );
      if (marked) {
        placeHost(marked, composer.host);
        if (refocus) composer.host.querySelector('textarea')?.focus();
      } else {
        closeComposer();
      }
    }

    const off = on(root, 'click', (event) => {
      const button = (event.target as Element).closest('.comment-add');
      const line = button?.closest<HTMLElement>('[data-comment-line]');
      const target = line && readCommentTarget(line);
      if (!line || !target || !oncomment || htmlRows !== rows) return;
      // Its error, if any, still has to be shown next to the draft.
      if (composer?.saving) return;
      const reopen =
        composer?.target.side !== target.side ||
        composer.target.line !== target.line;
      closeComposer();
      if (!reopen) return;

      const host = document.createElement('span');
      host.className = 'comment-host';
      placeHost(line, host);
      const app = mount(InlineComposer, {
        target: host,
        props: {
          label: `Comment on ${target.side === 'LEFT' ? 'old' : 'new'} line ${target.line}`,
          onsave: async (body: string): Promise<ApiResult<unknown>> => {
            if (!oncomment) {
              return {
                ok: false,
                error: { status: 409, message: 'Reload to comment.' },
              };
            }
            opened.saving = true;
            try {
              return await oncomment({ path: filename, ...target, body });
            } finally {
              opened.saving = false;
            }
          },
          ondone: closeComposer,
        },
      });
      const opened: Composer = { target, host, app, saving: false };
      composer = opened;
      host.querySelector('textarea')?.focus();
    });

    return () => {
      off();
      for (const app of threadMounts) if (app) void unmount(app);
    };
  }

  // Mounting reads reactive props, so only a new `html` may run it again.
  $effect(() => {
    if (html === null || !root) return;
    const element = root;
    return untrack(() => comments(element));
  });
</script>

{#if html === null}
  {#if failed}
    <div class="failed" role="alert">
      Comments on these lines couldn't be shown.
      <Button
        variant="secondary"
        onclick={() => {
          failed = false;
          attempt += 1;
        }}
      >
        Try again
      </Button>
    </div>
  {/if}
  {@render children()}
{:else}
  <div
    class={["shiki-hunk", side && `half ${side}`]}
    class:readonly={!oncomment}
    data-hunk={index}
    bind:this={root}
  >
    <!-- Shiki escapes the source; comments are mounted as components, never as HTML. -->
    {@html html}
  </div>
{/if}

<style>
  @reference "#app.css";

  .failed {
    position: sticky;
    left: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(2);
    box-sizing: border-box;
    width: 100cqi;
    padding: --spacing(2) --spacing(4);
    color: var(--color-danger-token);
    font-size: var(--text-sm);
  }

  /* Matches DiffLine: 76px gutter, 24px marker, 17px rows. */
  .shiki-hunk {
    & :global(pre) {
      margin: 0;
      background-color: transparent !important;
      font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      line-height: 17px;
    }

    /* A column, so the newlines between lines take no space. */
    & :global(code) {
      display: flex;
      flex-direction: column;
      font: inherit;
    }

    & :global(.line) {
      position: relative;
      min-height: 17px;
      padding: 0 8px 0 104px;
      background-color: light-dark(#ffffff, #161b22);
      white-space: pre;
    }

    & :global(.line.added) {
      background-color: light-dark(#e6f4ea, #122d1c);
    }

    & :global(.line.removed) {
      background-color: light-dark(#fce8e6, #3a1a1a);
    }

    & :global(.line::before) {
      position: absolute;
      left: 76px;
      width: 24px;
      color: light-dark(#475569, #8b949e);
      text-align: center;
      content: '';
    }

    & :global(.line.added::before) {
      content: '+';
    }

    & :global(.line.removed::before) {
      content: '-';
    }

    & :global(.comment-gutter) {
      position: absolute;
      inset: 0 auto 0 0;
      box-sizing: border-box;
      display: flex;
      gap: 4px;
      width: 76px;
      padding: 0 8px;
      background-color: light-dark(#f1f5f9, #0f1115);
      color: light-dark(#94a3b8, #484f58);
      font-size: 12px;
      user-select: none;
    }

    & :global(.comment-gutter::before),
    & :global(.comment-gutter::after) {
      width: 28px;
      text-align: right;
      content: attr(data-old);
    }

    & :global(.comment-gutter::after) {
      content: attr(data-new);
    }

    & :global(.comment-add) {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 1;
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
      font-weight: var(--font-weight-bold);
      opacity: 0;
      cursor: pointer;
    }

    & :global(.comment-add::before) {
      content: '+';
    }

    & :global(.line:hover .comment-add),
    & :global(.comment-add:focus-visible) {
      opacity: 1;
    }

    &.readonly :global(.comment-add) {
      display: none;
    }

    /* One half of a side-by-side diff: a single number in a 44px gutter. */
    &.half :global(.line) {
      padding-left: 72px;
    }

    &.half :global(.line::before) {
      left: 44px;
    }

    &.half :global(.comment-gutter) {
      width: 44px;
    }

    &.half.old :global(.comment-gutter::after),
    &.half.new :global(.comment-gutter::before) {
      display: none;
    }

    & :global(.line.blank) {
      background-color: var(--color-canvas-token);
    }

    /* As wide as the card, not the longest line. */
    & :global([data-comment-slot]),
    & :global(.comment-host) {
      position: sticky;
      left: 0;
      box-sizing: border-box;
      width: 100cqi;
      font-family: Geist, ui-sans-serif, system-ui, sans-serif;
      white-space: normal;
    }
  }
</style>
