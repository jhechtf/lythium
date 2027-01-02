<script lang="ts" module>
  import type { ReviewComment } from '@lythium/api/types';
  import type { ApiResult } from '#lib/review/guidedApi.ts';

  export type ThreadCommentProps = {
    comment: ReviewComment;
    /** The file the thread is on. */
    path: string;
    /** Shown next to the author, e.g. `Pending · Jan 2, 2026`. */
    timestamp: string;
    /** Saves new Markdown for the comment. Without it, no Edit button. */
    onedit?: (commentId: string, body: string) => Promise<ApiResult<unknown>>;
    /**
     * Deletes the comment. Without it, no Delete button. Once it succeeds the
     * comment leaves the thread, which takes focus.
     */
    ondelete?: (commentId: string) => Promise<ApiResult<unknown>>;
  };
</script>

<script lang="ts">
  import { tick } from 'svelte';
  import Comment from '#components/comment/comment.svelte';
  import CommentBody from '#components/commentBody/commentBody.svelte';
  import CommentInput from '#components/commentInput/commentInput.svelte';

  let { comment, path, timestamp, onedit, ondelete }: ThreadCommentProps =
    $props();

  // Only the reviewer's own pending comments; published ones can't change here.
  const own = $derived(comment.pending && comment.viewerDidAuthor);
  const canEdit = $derived(!!onedit && own && comment.viewerCanUpdate);
  const canDelete = $derived(!!ondelete && own && comment.viewerCanDelete);

  let mode = $state<'view' | 'edit' | 'confirm'>('view');
  let draft = $state('');
  let busy = $state(false);
  let failure = $state<string | null>(null);
  let root: HTMLElement | undefined = $state();

  /** Focuses a control of this comment once the markup has caught up. */
  async function focus(selector: string) {
    await tick();
    root?.querySelector<HTMLElement>(selector)?.focus();
  }

  function startEdit() {
    // The raw Markdown, not what it renders to.
    draft = comment.body;
    failure = null;
    mode = 'edit';
    void focus('textarea');
  }

  function backTo(action: 'edit' | 'delete') {
    mode = 'view';
    failure = null;
    void focus(`[data-action="${action}"]`);
  }

  async function save(body: string) {
    if (!onedit || busy) return;
    busy = true;
    failure = null;
    let result: ApiResult<unknown>;
    try {
      result = await onedit(comment.id, body);
    } catch {
      result = {
        ok: false,
        error: {
          status: 0,
          message:
            'Something went wrong. Reload to check whether the comment was saved.',
        },
      };
    }
    busy = false;
    if (result.ok) {
      backTo('edit');
    } else {
      // The edited text stays in the field for another try.
      failure = result.error.message;
      void focus('textarea');
    }
  }

  function askDelete() {
    failure = null;
    mode = 'confirm';
    void focus('[data-action="keep"]');
  }

  async function remove() {
    if (!ondelete || busy) return;
    busy = true;
    failure = null;
    let result: ApiResult<unknown>;
    try {
      result = await ondelete(comment.id);
    } catch {
      result = {
        ok: false,
        error: {
          status: 0,
          message:
            'Something went wrong. Reload to check whether the comment was deleted.',
        },
      };
    }
    busy = false;
    if (!result.ok) {
      backTo('delete');
      failure = result.error.message;
    }
  }

  function keepOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || busy) return;
    // Handled here, so review shortcuts on Escape leave it alone.
    event.preventDefault();
    backTo('delete');
  }
</script>

<div class="thread-comment" bind:this={root}>
  <Comment
    author={comment.author?.login ?? 'Deleted user'}
    avatarUrl={comment.author?.avatarUrl?.startsWith('https://')
      ? comment.author.avatarUrl
      : null}
    {timestamp}
    datetime={comment.createdAt}
    body={comment.body}
    actions={mode === 'view' && (canEdit || canDelete) ? controls : undefined}
    children={mode === 'edit' ? editor : comment.bodyHtml ? rendered : undefined}
  />
  {#if mode === 'confirm'}
    <div class="confirm">
      <p id="{comment.id}-confirm">
        Delete this pending comment? This can't be undone.
      </p>
      <button
        type="button"
        class="custom control danger"
        data-action="confirm-delete"
        aria-describedby="{comment.id}-confirm"
        disabled={busy}
        onclick={remove}
        onkeydown={keepOnEscape}
      >
        {busy ? 'Deleting…' : 'Delete comment'}
      </button>
      <button
        type="button"
        class="custom control"
        data-action="keep"
        aria-describedby="{comment.id}-confirm"
        disabled={busy}
        onclick={() => backTo('delete')}
        onkeydown={keepOnEscape}
      >
        Cancel
      </button>
    </div>
  {/if}
  {#if failure}
    <p class="error" role="alert">{failure}</p>
  {/if}
</div>

{#snippet controls()}
  {#if canEdit}
    <button
      type="button"
      class="custom control"
      data-action="edit"
      aria-label="Edit pending comment"
      onclick={startEdit}
    >
      Edit
    </button>
  {/if}
  {#if canDelete}
    <button
      type="button"
      class="custom control"
      data-action="delete"
      aria-label="Delete pending comment"
      onclick={askDelete}
    >
      Delete
    </button>
  {/if}
{/snippet}

{#snippet rendered()}
  <CommentBody html={comment.bodyHtml} filename={path} url={comment.htmlUrl} />
{/snippet}

{#snippet editor()}
  <CommentInput
    bind:value={draft}
    label="Edit pending comment"
    placeholder=""
    hint="Markdown supported"
    submitLabel={busy ? 'Saving…' : 'Save'}
    disabled={busy}
    onsubmit={save}
    oncancel={() => backTo('edit')}
  />
{/snippet}

<style>
  @reference "#app.css";

  .thread-comment {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
  }

  .control {
    padding: 0 --spacing(1);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-link-token);
    font-size: var(--text-xs);
    font-weight: var(--font-weight-medium);
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 1px;
    }

    &:disabled {
      cursor: not-allowed;
      opacity: 0.5;
    }

    &.danger {
      color: var(--color-danger-token);
    }
  }

  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: --spacing(2);
    color: var(--color-on-card-token);
    font-size: var(--text-sm);

    & .control {
      font-size: var(--text-sm);
    }
  }

  .error {
    color: var(--color-danger-token);
    font-size: var(--text-sm);
  }
</style>
