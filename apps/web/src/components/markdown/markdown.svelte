<script lang="ts" module>
  import type { ClassValue } from 'svelte/elements';

  export type MarkdownProps = {
    /**
     * Markdown already rendered *and sanitized* by GitHub (`body_html`). It is
     * inserted as it is, so never pass HTML from anywhere else.
     */
    html: string;
    class?: ClassValue;
  };
</script>

<script lang="ts">
  let { html, class: className }: MarkdownProps = $props();
</script>

<!-- Figma "PR description body" (node 185:3172). -->
<div class={['markdown', className]}>
  {@html html}
</div>

<style>
  @reference "#app.css";

  .markdown {
    color: var(--color-secondary-token);
    font-size: var(--text-sm);
    line-height: 22px;
    overflow-wrap: anywhere;

    & :global(:is(p, ul, ol, pre, table, blockquote, details, hr)) {
      margin: 0 0 --spacing(3);
    }

    & :global(:is(h1, h2, h3, h4, h5, h6)) {
      margin: --spacing(5) 0 --spacing(2);
      color: var(--color-on-card-token);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-bold);
      line-height: 24px;
      text-decoration: none;
    }

    & :global(h1) {
      font-size: var(--text-lg);
    }

    & :global(:is(h2, h3)) {
      font-size: var(--text-base);
    }

    & > :global(:first-child) {
      margin-top: 0;
    }

    & :global(:is(strong, b, th)) {
      color: var(--color-on-card-token);
      font-weight: var(--font-weight-bold);
    }

    & :global(a) {
      color: var(--color-link-token);
      text-decoration: underline;
    }

    & :global(:is(ul, ol)) {
      padding-left: --spacing(5);
      list-style: disc;
    }

    & :global(ol) {
      list-style: decimal;
    }

    & :global(li) {
      margin-bottom: --spacing(2);
    }

    & :global(li > :is(ul, ol)) {
      margin: --spacing(2) 0 0;
    }

    & :global(.contains-task-list) {
      padding-left: 0;
      list-style: none;
    }

    & :global(:is(code, pre, kbd)) {
      font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
    }

    /* The swatch GitHub adds after a color code, with its size and color inline. */
    & :global(code > .circle) {
      display: inline-block;
      margin-left: --spacing(1);
      border-color: var(--color-card-border-token);
      border-radius: 9999px;
    }

    & :global(pre) {
      padding: --spacing(3);
      border: 1px solid var(--color-card-border-token);
      border-radius: var(--radius-md);
      background-color: var(--color-canvas-token);
      overflow-x: auto;
    }

    & :global(blockquote) {
      padding-left: --spacing(3);
      border-left: 3px solid var(--color-card-border-token);
      color: var(--color-muted-token);
    }

    /* Wide tables scroll on their own instead of widening the page. */
    & :global(table) {
      display: block;
      width: max-content;
      max-width: 100%;
      border-collapse: collapse;
      overflow-x: auto;
    }

    & :global(:is(th, td)) {
      padding: --spacing(1) --spacing(3);
      border: 1px solid var(--color-card-border-token);
      text-align: left;
    }

    & :global(hr) {
      border: 0;
      border-top: 1px solid var(--color-card-border-token);
    }

    & :global(summary) {
      cursor: pointer;
    }

    & :global(:is(img, video)) {
      display: inline-block;
      max-width: 100%;
      height: auto;
      border-radius: var(--radius-sm);
    }
  }
</style>
