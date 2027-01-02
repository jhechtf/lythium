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
    /** Edits one of the reviewer's own pending comments. */
    onedit?: (commentId: string, body: string) => Promise<ApiResult<unknown>>;
    /** Deletes one of the reviewer's own pending comments. */
    ondelete?: (commentId: string) => Promise<ApiResult<unknown>>;
    /** Shown until Shiki has loaded, and if it fails to. */
    children: Snippet;
  };
</script>

<script lang="ts">
  import type { ShikiTransformer } from 'shiki/core';
  import { mount, onDestroy, unmount, untrack } from 'svelte';
  import { on } from 'svelte/events';
  import Button from '#components/button/button.svelte';
  import ReviewThread from '#components/reviewThread/reviewThread.svelte';
  import {
    commentTransformer,
    readCommentTarget,
    threadsByRow,
  } from '#lib/highlight/commentTransformer.ts';
  import { lineKey } from '#lib/review/guided.ts';
  import InlineComposer from './inlineComposer.svelte';

  let {
    filename,
    index,
    rows,
    side,
    threads,
    oncomment,
    onreply,
    onedit,
    ondelete,
    children,
  }: ShikiHunkProps = $props();

  /** Shiki paints its theme's background on `<pre>`; the rows have their own. */
  const transparentPre: ShikiTransformer = {
    name: 'lythium:transparent-pre',
    pre(node) {
      const { style } = node.properties;
      if (typeof style !== 'string') return;
      node.properties.style = style
        .split(';')
        .filter((declaration) => !/^\s*background-color\s*:/.test(declaration))
        .join(';');
    },
  };

  let html = $state<string | null>(null);
  /** The rows `html` shows; behind `rows` until the next render is done. */
  let htmlRows: (DiffRow | null)[] | null = null;
  let root: HTMLElement | undefined = $state();
  let failed = $state(false);
  let attempt = $state(0);

  type Mounted = { host: HTMLElement; app: object };
  type Target = NonNullable<ReturnType<typeof readCommentTarget>>;

  // Both outlive a redraw, so drafts, saves and errors in them do too.
  const threadMounts = new Map<string, Mounted>();
  const composers = new Map<string, Mounted & { target: Target }>();
  let focused: HTMLElement | null = null;

  // Which threads sit under which row. Replies, and threads elsewhere in the
  // file, leave it unchanged, so they don't run Shiki again.
  const placement = $derived.by(() => {
    const byRow = threadsByRow(rows, threads, side);
    return rows
      .map((row) => (row && byRow.get(row)?.map((t) => t.id).join(' ')) ?? '')
      .join('\n');
  });

  // Compared as text, so a new file object with the same name doesn't run Shiki.
  const name = $derived(filename);

  $effect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void placement;
    void attempt;
    const path = name;
    const lines = rows;
    const half = side;
    const transformers = [
      commentTransformer(lines, untrack(() => threads), half),
      transparentPre,
    ];
    import('#lib/highlight/highlighter.ts')
      .then(({ getDiffHighlighter }) => getDiffHighlighter())
      .then((highlighter) =>
        highlighter.renderRows(path, lines, transformers, { signal }),
      )
      .then((result) => {
        if (signal.aborted) return;
        // The redraw takes threads and composers out of the page and back in.
        const active = document.activeElement;
        focused =
          active instanceof HTMLElement && root?.contains(active)
            ? active
            : null;
        html = result;
        htmlRows = lines;
        failed = false;
      })
      .catch(() => {
        if (signal.aborted) return;
        // Back to the plain rows, saying that the comments are missing.
        html = null;
        failed = true;
      });
    return () => controller.abort();
  });

  function drop(mounts: Map<string, Mounted>, key: string) {
    const mounted = mounts.get(key);
    if (!mounted) return;
    mounts.delete(key);
    void unmount(mounted.app);
    mounted.host.remove();
  }
  onDestroy(() => {
    for (const id of [...threadMounts.keys()]) drop(threadMounts, id);
    for (const key of [...composers.keys()]) drop(composers, key);
  });

  function mountThread(initial: Thread): Mounted {
    const { id } = initial;
    const host = document.createElement('div');
    const app = mount(ReviewThread, {
      target: host,
      props: {
        // A thread that's gone (its last comment deleted) shows nothing
        // until the redraw takes its slot away.
        get thread() {
          return threads.find((t) => t.id === id) ?? { ...initial, comments: [] };
        },
        get onreply() {
          return onreply;
        },
        get onedit() {
          return onedit;
        },
        get ondelete() {
          return ondelete;
        },
      },
    });
    return { host, app };
  }

  /** Puts a composer's host under its line, after any threads there. */
  function placeHost(line: Element, host: HTMLElement) {
    const slot = line.nextElementSibling;
    (slot?.matches('[data-comment-slot]') ? slot : line).after(host);
  }

  /** Puts threads in the transformer's slots, and opens composers on demand. */
  function comments(root: HTMLElement) {
    const shown = new Set<string>();
    for (const slot of root.querySelectorAll<HTMLElement>(
      '[data-comment-slot]',
    )) {
      for (const id of (slot.dataset.commentSlot ?? '').split(' ')) {
        const thread = threads.find((t) => t.id === id);
        if (!thread) continue;
        const mounted = threadMounts.get(id) ?? mountThread(thread);
        threadMounts.set(id, mounted);
        shown.add(id);
        slot.append(mounted.host);
      }
    }
    for (const id of [...threadMounts.keys()]) {
      if (!shown.has(id)) drop(threadMounts, id);
    }

    for (const [key, { target, host }] of [...composers]) {
      const line = root.querySelector(
        `[data-comment-side="${target.side}"][data-comment-line="${target.line}"]`,
      );
      if (line) placeHost(line, host);
      else drop(composers, key);
    }

    if (focused?.isConnected) focused.focus();
    focused = null;

    return on(root, 'click', (event) => {
      const button = (event.target as Element).closest('.comment-add');
      const line = button?.closest<HTMLElement>('[data-comment-line]');
      const target = line && readCommentTarget(line);
      if (!line || !target || !oncomment || htmlRows !== rows) return;

      // Each line has its own composer; "+" again closes it once it's empty.
      const key = lineKey(target.side, target.line);
      const field = composers.get(key)?.host.querySelector('textarea');
      if (field) {
        if (field.value.trim() === '') drop(composers, key);
        else field.focus();
        return;
      }

      const host = document.createElement('span');
      host.className = 'comment-host';
      placeHost(line, host);
      const app = mount(InlineComposer, {
        target: host,
        props: {
          label: `Comment on ${target.side === 'LEFT' ? 'old' : 'new'} line ${target.line}`,
          onsave: async (body: string): Promise<ApiResult<unknown>> =>
            oncomment
              ? oncomment({ path: filename, ...target, body })
              : {
                  ok: false,
                  error: { status: 409, message: 'Reload to comment.' },
                },
          // Only its own: a newer composer may hold this line by now.
          ondone: () => {
            if (composers.get(key)?.app === app) drop(composers, key);
          },
        },
      });
      composers.set(key, { target, host, app });
      host.querySelector('textarea')?.focus();
    });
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
      font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: var(--text-ui);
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
      background-color: var(--color-thread-token);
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
      color: var(--color-muted-token);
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
      color: var(--color-subdued-token);
      font-size: var(--text-xs);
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
