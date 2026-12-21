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
    border-radius: 8px;
    background-color: light-dark(#f8fafc, #0f1115);
    font-family: Geist, ui-sans-serif, system-ui, sans-serif;
    line-height: normal;
  }

  .avatar {
    display: block;
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border-radius: 16px;
    background-color: light-dark(#94a3b8, #484f58);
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
    color: light-dark(#0f172a, #c9d1d9);
    font-size: 13px;
    font-weight: 600;
  }

  /* The author gives way first; a long localized time truncates at half the row. */
  .timestamp {
    flex: 0 0 auto;
    max-width: 50%;
    overflow: hidden;
    text-overflow: ellipsis;
    color: light-dark(#94a3b8, #8b949e);
    font-size: 12px;
    font-weight: 400;
  }

  .body {
    color: light-dark(#475569, #c9d1d9);
    font-size: 14px;
    font-weight: 400;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
