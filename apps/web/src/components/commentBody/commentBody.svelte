<script lang="ts" module>
  export type CommentBodyProps = {
    /** The comment as GitHub rendered and sanitized it; see `<Markdown>`. */
    html: string;
    /** The file commented on, whose language suggested changes are in. */
    filename: string;
    /** The comment on GitHub, which relative links are relative to. */
    url?: string | null;
  };
</script>

<script lang="ts">
  import Markdown from '#components/markdown/markdown.svelte';
  import { commentHtml, highlightCode } from '#lib/review/commentHtml.ts';

  let { html, filename, url }: CommentBodyProps = $props();

  let root: HTMLElement | undefined = $state();
  const prepared = $derived(commentHtml(html, url ?? 'https://github.com'));

  $effect(() => {
    void prepared;
    if (!root) return;
    const controller = new AbortController();
    highlightCode(root, filename, controller.signal).catch(() => {
      // Leave the code as plain text.
    });
    return () => controller.abort();
  });
</script>

<!-- A review comment's Markdown, with highlighted code and suggested changes. -->
<div class="comment-body" bind:this={root}>
  <Markdown html={prepared} />
</div>

<style>
  @reference "#app.css";

  .comment-body {
    min-width: 0;
    /* `<Comment>` keeps line breaks for plain text; here they are only source. */
    white-space: normal;

    & :global(.markdown) {
      color: inherit;
    }

    & :global(.markdown > :last-child) {
      margin-bottom: 0;
    }

    & :global(.markdown pre) {
      /* The background the syntax colors are checked against. */
      background-color: var(--color-thread-token);
      color: var(--color-on-card-token);
      font-size: var(--text-xs);
      white-space: pre;
      overflow-wrap: normal;
    }

    & :global(pre code) {
      font-size: inherit;
    }

    /* As wide as the longest line, so row colors reach its end. */
    & :global(pre.code code) {
      display: block;
      width: max-content;
      min-width: 100%;
    }

    & :global(pre.code .line) {
      display: block;
    }

    & :global(.suggestion) {
      margin: 0 0 --spacing(3);
      border: 1px solid var(--color-card-border-token);
      border-radius: var(--radius-md);
      overflow: hidden;
    }

    & :global(.suggestion-title) {
      margin: 0;
      padding: --spacing(1) --spacing(3);
      border-bottom: 1px solid var(--color-card-border-token);
      color: var(--color-muted-token);
      font-size: var(--text-xs);
    }

    & :global(.suggestion pre) {
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 0;
    }

    & :global(.suggestion .line) {
      padding-right: --spacing(3);
    }

    & :global(.suggestion .line::before) {
      display: inline-block;
      width: --spacing(6);
      color: var(--color-muted-token);
      text-align: center;
    }

    & :global(.suggestion .line.removed) {
      background-color: var(--color-removed-line-token);
    }

    & :global(.suggestion .line.removed::before) {
      content: '-';
    }

    & :global(.suggestion .line.added) {
      background-color: var(--color-added-line-token);
    }

    & :global(.suggestion .line.added::before) {
      content: '+';
    }
  }
</style>
