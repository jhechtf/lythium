<script lang="ts" module>
  import type { ReviewEvent, SubmitReviewResponse } from '@lythium/api/types';
  import type { ApiResult } from '#lib/review/guidedApi.ts';

  export type FinishReviewProps = {
    /** Comments waiting in the reviewer's pending review; null when unknown. */
    pendingCount: number | null;
    /** Submits the review with the existing review endpoint. */
    onsubmit: (req: {
      event: ReviewEvent;
      body?: string;
    }) => Promise<ApiResult<SubmitReviewResponse>>;
  };

  const EVENTS: { value: ReviewEvent; label: string }[] = [
    { value: 'COMMENT', label: 'Comment' },
    { value: 'APPROVE', label: 'Approve' },
    { value: 'REQUEST_CHANGES', label: 'Request changes' },
  ];
</script>

<script lang="ts">
  import Button from '#components/button/button.svelte';

  let { pendingCount, onsubmit }: FinishReviewProps = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let event = $state<ReviewEvent>('COMMENT');
  let body = $state('');
  let saving = $state(false);
  let failure = $state<string | null>(null);
  let done = $state<SubmitReviewResponse | null>(null);

  const pendingText = $derived(
    pendingCount === null
      ? 'Any comments in your pending review will be published with it.'
      : pendingCount === 0
        ? 'You have no pending comments.'
        : `Your ${pendingCount} pending ${pendingCount === 1 ? 'comment' : 'comments'} will be published with it.`,
  );

  function openDialog() {
    failure = null;
    dialog?.showModal();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (saving) return;
    saving = true;
    failure = null;
    const text = body.trim();
    const result = await onsubmit({ event, body: text ? body : undefined });
    saving = false;
    if (result.ok) {
      done = result.data;
      body = '';
      dialog?.close();
    } else {
      failure =
        result.error.code === 'stale_head'
          ? `${result.error.message} Reload the page to review the latest commits.`
          : result.error.message;
    }
  }
</script>

<div class="finish-review">
  {#if done}
    <p class="done" role="status">
      Review submitted{#if done.htmlUrl?.startsWith('https://')}
        · <a href={done.htmlUrl} target="_blank" rel="noreferrer">View on GitHub</a>{/if}
    </p>
  {/if}
  <Button type="button" onclick={openDialog} aria-haspopup="dialog">
    Finish Review
  </Button>

  <dialog bind:this={dialog} aria-labelledby="finish-review-title">
    <form class="form" onsubmit={submit}>
      <h2 id="finish-review-title">Finish your review</h2>
      <p class="muted">{pendingText}</p>
      <label class="summary">
        <span>Summary</span>
        <textarea bind:value={body} rows="4" disabled={saving}></textarea>
      </label>
      <fieldset disabled={saving}>
        <legend class="sr-only">Review decision</legend>
        {#each EVENTS as option (option.value)}
          <label class="choice">
            <input type="radio" name="event" value={option.value} bind:group={event} />
            {option.label}
          </label>
        {/each}
      </fieldset>
      {#if failure}<p class="error" role="alert">{failure}</p>{/if}
      <div class="actions">
        <Button type="button" variant="secondary" onclick={() => dialog?.close()}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? 'Submitting…' : 'Submit review'}
        </Button>
      </div>
    </form>
  </dialog>
</div>

<style>
  .finish-review {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .done {
    color: light-dark(#15803d, #3fb950);
    font-size: 13px;
    white-space: nowrap;

    & a {
      color: light-dark(#2563eb, #58a6ff);
    }
  }

  dialog {
    width: min(480px, calc(100vw - 32px));
    margin: auto;
    padding: 24px;
    border: 1px solid light-dark(#e2e8f0, #21262d);
    border-radius: 12px;
    background-color: light-dark(#ffffff, #1a1d24);
    color: light-dark(#0f172a, #c9d1d9);

    &::backdrop {
      background-color: rgb(0 0 0 / 0.5);
    }
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  h2 {
    font-size: 18px;
    font-weight: var(--font-weight-bold);
  }

  .muted {
    color: light-dark(#475569, #8b949e);
    font-size: 13px;
  }

  .summary {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    font-weight: var(--font-weight-semibold);

    & textarea {
      padding: 8px 12px;
      border: 1px solid light-dark(#e2e8f0, #21262d);
      border-radius: 8px;
      background-color: var(--color-inset-token);
      color: inherit;
      font: inherit;
      font-weight: var(--font-weight-normal);
      resize: vertical;
    }
  }

  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    border: 0;
    padding: 0;
  }

  .choice {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
  }

  .error {
    color: light-dark(#b91c1c, #f85149);
    font-size: 13px;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
