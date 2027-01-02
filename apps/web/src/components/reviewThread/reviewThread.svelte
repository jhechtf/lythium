<script lang="ts" module>
  import type { ReviewComment, ReviewThread } from '@lythium/api/types';
  import type { ApiResult } from '#lib/review/guidedApi.ts';

  export type ReviewThreadProps = {
    thread: ReviewThread;
    /** Saves a reply in the reviewer's pending review. Without it, no reply box. */
    onreply?: (threadId: string, body: string) => Promise<ApiResult<unknown>>;
    /** Saves an edit to one of the reviewer's own pending comments. */
    onedit?: (commentId: string, body: string) => Promise<ApiResult<unknown>>;
    /** Deletes one of the reviewer's own pending comments. */
    ondelete?: (commentId: string) => Promise<ApiResult<unknown>>;
  };

  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  function when(comment: ReviewComment) {
    const date = new Date(comment.createdAt);
    return Number.isNaN(date.getTime()) ? '' : format.format(date);
  }

  /** Line(s) the thread is on, e.g. `line 12` or `lines 10–14 (old)`. */
  function where(thread: ReviewThread) {
    const line = thread.line ?? thread.originalLine;
    const start = thread.line === null ? thread.originalStartLine : thread.startLine;
    const side = thread.side === 'LEFT' ? ' (old)' : '';
    if (line === null) return 'File';
    return start !== null && start !== line
      ? `Lines ${start}–${line}${side}`
      : `Line ${line}${side}`;
  }
</script>

<script lang="ts">
  import { tick } from 'svelte';
  import Badge from '#components/badge/badge.svelte';
  import CommentInput from '#components/commentInput/commentInput.svelte';
  import ThreadComment from './threadComment.svelte';

  let { thread, onreply, onedit, ondelete }: ReviewThreadProps = $props();

  let section: HTMLElement | undefined = $state();

  let draft = $state('');
  let saving = $state(false);
  let failure = $state<string | null>(null);

  async function reply(body: string) {
    if (!onreply || saving) return;
    saving = true;
    failure = null;
    const result = await onreply(thread.id, body);
    saving = false;
    if (result.ok) draft = '';
    else failure = result.error.message;
  }

  /**
   * Deletes a comment, then keeps focus nearby: on the thread while it has
   * comments, or else on the diff around it, since an empty thread goes away.
   */
  async function remove(commentId: string): Promise<ApiResult<unknown>> {
    if (!ondelete) throw new Error('No ondelete');
    const around =
      section?.parentElement?.closest<HTMLElement>('[tabindex="0"]') ??
      section?.closest('details')?.querySelector<HTMLElement>('summary') ??
      null;
    const result = await ondelete(commentId);
    if (result.ok) {
      await tick();
      if (section?.isConnected && thread.comments.length > 0) section.focus();
      else around?.focus();
    }
    return result;
  }
</script>

<!--
  An inline review thread: Comment rows (GitHub's rendered Markdown, or the
  source as text without it) and a reply Comment Input. Replies stay in the reviewer's pending review until Finish
  Review publishes them.
-->
{#if thread.comments.length > 0}
<section
  class="thread"
  aria-label="Review thread on {where(thread).toLowerCase()}"
  tabindex="-1"
  bind:this={section}
>
  <p class="meta">
    <span>{where(thread)}</span>
    {#if thread.isOutdated}<Badge>Outdated</Badge>{/if}
    {#if thread.isResolved}<Badge variant="success">Resolved</Badge>{/if}
  </p>
  {#each thread.comments as comment (comment.id)}
    <ThreadComment
      {comment}
      path={thread.path}
      timestamp={comment.pending ? `Pending · ${when(comment)}` : when(comment)}
      {onedit}
      ondelete={ondelete && remove}
    />
  {/each}
  {#if onreply && thread.viewerCanReply}
    <CommentInput
      bind:value={draft}
      label="Reply to this thread"
      placeholder="Reply…"
      hint="Saved to your pending review until you finish it"
      submitLabel={saving ? 'Saving…' : 'Reply'}
      disabled={saving}
      onsubmit={reply}
    />
  {/if}
  {#if failure}
    <p class="error" role="alert">{failure}</p>
  {/if}
</section>
{/if}

<style>
  @reference "#app.css";

  .thread {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
    padding: --spacing(3) --spacing(4);
    border-block: 1px solid var(--color-card-border-token);
    background-color: var(--color-thread-token);
    font-family: Geist, ui-sans-serif, system-ui, sans-serif;

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: -2px;
    }
  }

  .meta {
    display: flex;
    align-items: center;
    gap: --spacing(2);
    color: var(--color-muted-token);
    font-size: var(--text-xs);
  }

  .error {
    color: var(--color-danger-token);
    font-size: var(--text-sm);
  }
</style>
