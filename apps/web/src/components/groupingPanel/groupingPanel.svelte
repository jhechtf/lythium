<script lang="ts" module>
  import type { DiffFile } from '@lythium/api/types';
  import type { GroupingEditor } from '#lib/review/groupingEditor.svelte.ts';

  export type GroupingPanelProps = {
    editor: GroupingEditor;
    /** Every file the PR changes. */
    files: DiffFile[];
    /** Leaves the panels; the saved groups show in the guided review. */
    onclose: () => void;
  };
</script>

<script lang="ts">
  import { LayoutTemplateIcon, SparklesIcon } from 'lucide-svelte';
  import Alert from '#components/alert/alert.svelte';
  import GuidedClustering from './guidedClustering.svelte';
  import ManualGrouping from './manualGrouping.svelte';

  let { editor, files, onclose }: GroupingPanelProps = $props();

  const modes = [
    { value: 'guided', label: 'AI Guided Clustering', icon: SparklesIcon },
    { value: 'manual', label: 'Manual Grouping', icon: LayoutTemplateIcon },
  ] as const;
</script>

<!-- Figma "guided-panel" / "manual-panel" (node 57:1637). -->
<section class="panel" aria-labelledby="grouping-title">
  <header class="head">
    <h2 id="grouping-title">Review groups</h2>
    <p>
      Group this pull request's changes so reviewers can work through them in
      order.
    </p>
  </header>

  <div class="modes" role="tablist" aria-label="Grouping mode">
    {#each modes as mode (mode.value)}
      <button
        type="button"
        role="tab"
        class="custom mode"
        id="grouping-tab-{mode.value}"
        aria-controls="grouping-panel-{mode.value}"
        aria-selected={editor.mode === mode.value}
        onclick={() => {
          editor.mode = mode.value;
        }}
      >
        <mode.icon size="14" aria-hidden="true" />
        {mode.label}
      </button>
    {/each}
  </div>

  {#if editor.review.stale}
    <Alert variant="warning">
      This pull request has new commits since the page loaded. Reload to group
      the current changes; saving is paused until then.
    </Alert>
  {:else if editor.forbidden}
    <Alert variant="warning">
      Only the PR author or someone with push access can change review groups.
      You can still review the saved groups.
    </Alert>
  {/if}

  <div
    role="tabpanel"
    id="grouping-panel-{editor.mode}"
    aria-labelledby="grouping-tab-{editor.mode}"
    class="body"
  >
    {#if editor.mode === 'guided'}
      <GuidedClustering {editor} {files} {onclose} />
    {:else}
      <ManualGrouping {editor} {files} {onclose} />
    {/if}
  </div>
</section>

<style>
  @reference "#app.css";

  .panel {
    display: flex;
    flex-direction: column;
    gap: --spacing(5);
    width: 100%;
    max-width: 960px;
    margin: 0 auto;
    padding: --spacing(6);
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-2xl);
    background-color: var(--color-card-token);
    color: var(--color-on-card-token);
  }

  .head {
    display: flex;
    flex-direction: column;
    gap: --spacing(1);

    & h2 {
      font-size: var(--text-xl);
      font-weight: var(--font-weight-bold);
    }

    & p {
      color: var(--color-muted-token);
      font-size: var(--text-sm);
    }
  }

  .modes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    padding: 3px;
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-lg);
    background-color: var(--color-inset-token);
  }

  .mode {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: --spacing(1.5);
    padding: --spacing(1.5) --spacing(3);
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--color-muted-token);
    font-size: var(--text-sm);
    cursor: pointer;

    &[aria-selected='true'] {
      background-color: var(--color-card-token);
      color: var(--color-on-card-token);
      font-weight: var(--font-weight-semibold);
      box-shadow: var(--shadow-xs);
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 2px;
    }
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: --spacing(5);
  }
</style>
