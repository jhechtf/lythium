<script lang="ts" module>
  import type { ReviewComment, ReviewThread } from '@lythium/api/types';
  import type { ApiResult } from '#lib/review/guidedApi.ts';

  export type ReviewThreadProps = {
    thread: ReviewThread;
    /** Saves a reply in the reviewer's pending review. Without it, no reply box. */
    onreply?: (threadId: string, body: string) => Promise<ApiResult<unknown>>;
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
  import Badge from '#components/badge/badge.svelte';
  import Comment from '#components/comment/comment.svelte';
  import CommentInput from '#components/commentInput/commentInput.svelte';

  let { thread, onreply }: ReviewThreadProps = $props();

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
</script>

<!--
  An inline review thread: Comment rows (text only, never HTML) and a reply
  Comment Input. Replies stay in the reviewer's pending review until Finish
  Review publishes them.
-->
<section class="thread" aria-label="Review thread on {where(thread).toLowerCase()}">
  <p class="meta">
    <span>{where(thread)}</span>
    {#if thread.isOutdated}<Badge>Outdated</Badge>{/if}
    {#if thread.isResolved}<Badge variant="success">Resolved</Badge>{/if}
  </p>
  {#each thread.comments as comment (comment.id)}
    <Comment
      author={comment.author?.login ?? 'Deleted user'}
      avatarUrl={comment.author?.avatarUrl?.startsWith('https://')
        ? comment.author.avatarUrl
        : null}
      timestamp={comment.pending ? `Pending · ${when(comment)}` : when(comment)}
      datetime={comment.createdAt}
      body={comment.body}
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
