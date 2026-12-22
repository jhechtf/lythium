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
  @reference "#app.css";

  .finish-review {
    display: flex;
    align-items: center;
    gap: --spacing(3);
  }

  .done {
    color: var(--color-success-token);
    font-size: var(--text-sm);
    white-space: nowrap;

    & a {
      color: var(--color-link-token);
    }
  }

  dialog {
    width: min(480px, calc(100vw - --spacing(8)));
    margin: auto;
    padding: --spacing(6);
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-xl);
    background-color: var(--color-card-token);
    color: var(--color-on-card-token);

    &::backdrop {
      background-color: oklch(from var(--color-black) l c h / 0.5);
    }
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: --spacing(4);
  }

  h2 {
    font-size: var(--text-lg);
    line-height: var(--text-lg--line-height);
    font-weight: var(--font-weight-bold);
  }

  .muted {
    color: var(--color-muted-token);
    font-size: var(--text-sm);
  }

  .summary {
    display: flex;
    flex-direction: column;
    gap: --spacing(1.5);
    font-size: var(--text-sm);
    font-weight: var(--font-weight-semibold);

    & textarea {
      padding: --spacing(2) --spacing(3);
      border: 1px solid var(--color-card-border-token);
      border-radius: var(--radius-lg);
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
    gap: --spacing(2) --spacing(4);
    border: 0;
    padding: 0;
  }

  .choice {
    display: inline-flex;
    align-items: center;
    gap: --spacing(1.5);
    font-size: var(--text-sm);
  }

  .error {
    color: var(--color-danger-token);
    font-size: var(--text-sm);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: --spacing(2);
  }
</style>
