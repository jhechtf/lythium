<script lang="ts">
  import CommentInput from '#components/commentInput/commentInput.svelte';
  import type { ApiResult } from '#lib/review/guidedApi.ts';

  type Props = {
    label: string;
    /** Saves the comment in the reviewer's pending review. */
    onsave: (body: string) => Promise<ApiResult<unknown>>;
    /** Called once the comment is saved. */
    ondone: () => void;
  };

  let { label, onsave, ondone }: Props = $props();

  let draft = $state('');
  let saving = $state(false);
  let failure = $state<string | null>(null);

  async function submit(body: string) {
    if (saving) return;
    saving = true;
    failure = null;
    try {
      const result = await onsave(body);
      if (result.ok) ondone();
      else failure = result.error.message;
    } catch {
      // It may have been saved, so a blind retry could post it twice.
      failure =
        'Something went wrong. Reload to check whether the comment was saved.';
    } finally {
      saving = false;
    }
  }
</script>

<div class="composer">
  <CommentInput
    bind:value={draft}
    {label}
    hint="Saved to your pending review until you finish it"
    submitLabel={saving ? 'Saving…' : 'Add comment'}
    disabled={saving}
    onsubmit={submit}
  />
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
</div>

<style>
  @reference "#app.css";

  .composer {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
    padding: --spacing(4);
    background-color: var(--color-card-token);
  }

  .error {
    color: var(--color-danger-token);
    font-size: var(--text-sm);
  }
</style>
