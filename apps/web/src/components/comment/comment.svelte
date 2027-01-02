<script lang="ts" module>
import type { Snippet } from 'svelte';
import type { ClassValue } from 'svelte/elements';

export type CommentProps = {
	/** Display name of the comment's author. */
	author: string;
	/** Author's avatar URL. Without one, a neutral placeholder circle is shown. */
	avatarUrl?: string | null;
	/** Human-readable time, e.g. `2 hours ago`. */
	timestamp: string;
	/** Machine-readable time for the `<time>` element, e.g. an ISO string. */
	datetime?: string;
	/** Comment text. Ignored when `children` is supplied. */
	body?: string;
	/** Rich comment content, rendered in place of `body`. */
	children?: Snippet<[]>;
	/** Controls at the end of the author row, e.g. Edit and Delete. */
	actions?: Snippet<[]>;
	class?: ClassValue;
};
</script>

<script lang="ts">
  let {
    author,
    avatarUrl,
    timestamp,
    datetime,
    body,
    children,
    actions,
    class: className,
  }: CommentProps = $props();
</script>

<!--
  Figma "Comment" (node 26:233): Theme=Light (26:219) / Theme=Dark (26:226)
  collapsed onto light-dark(); the theme follows the inherited `color-scheme`.
  Unlike the static Figma sample, long bodies wrap instead of overflowing.
-->
<article class={["comment", className]}>
  {#if avatarUrl}
    <img class="avatar" src={avatarUrl} alt="" width="32" height="32" referrerpolicy="no-referrer" />
  {:else}
    <span class="avatar" aria-hidden="true"></span>
  {/if}
  <div class="content">
    <header class="meta">
      <span class="author">{author}</span>
      <time class="timestamp" datetime={datetime} title={timestamp}>{timestamp}</time>
      {#if actions}<span class="actions">{@render actions()}</span>{/if}
    </header>
    <div class="body">
      {#if children}{@render children()}{:else}{body}{/if}
    </div>
  </div>
</article>

<style>
  .comment {
    box-sizing: border-box;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    width: 100%;
    min-width: 0;
    padding: 12px 16px;
    /* Dark has a 1px border; Light keeps a transparent one so both themes share geometry. */
    border: 1px solid light-dark(transparent, #21262d);
    border-radius: var(--radius-lg);
    background-color: var(--color-canvas-token);
    font-family: Geist, ui-sans-serif, system-ui, sans-serif;
    line-height: normal;
  }

  .avatar {
    display: block;
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border-radius: var(--radius-2xl);
    background-color: var(--color-subdued-token);
    object-fit: cover;
  }

  .content {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .meta {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    white-space: nowrap;
  }

  .author {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--color-on-card-token);
    font-size: var(--text-ui);
    font-weight: var(--font-weight-semibold);
  }

  /* The author gives way first; a long localized time truncates at half the row. */
  .timestamp {
    flex: 0 0 auto;
    max-width: 50%;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--color-subtle-token);
    font-size: var(--text-xs);
    font-weight: var(--font-weight-normal);
  }

  .actions {
    display: flex;
    flex-shrink: 0;
    gap: calc(var(--spacing) * 1);
    margin-inline-start: auto;
  }

  .body {
    color: light-dark(#475569, #c9d1d9);
    font-size: var(--text-sm);
    font-weight: var(--font-weight-normal);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
