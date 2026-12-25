<script lang="ts" module>
  import type { DiffFile } from '@lythium/api/types';
  import type { GroupingEditor } from '#lib/review/groupingEditor.svelte.ts';

  export type GuidedClusteringProps = {
    editor: GroupingEditor;
    files: DiffFile[];
    onclose: () => void;
  };
</script>

<script lang="ts">
  import {
    ArrowRightIcon,
    ChevronRightIcon,
    FileIcon,
    RefreshCwIcon,
  } from 'lucide-svelte';
  import Alert from '#components/alert/alert.svelte';
  import Badge from '#components/badge/badge.svelte';
  import Button from '#components/button/button.svelte';
  import DiffStats from '#components/diffStats/diffStats.svelte';
  import {
    GRANULARITIES,
    previewSource,
    STRATEGIES,
  } from '#lib/review/grouping.ts';

  let { editor, files, onclose }: GuidedClusteringProps = $props();

  const byPath = $derived(new Map(files.map((f) => [f.filename, f])));
  const level = $derived(
    Math.max(
      0,
      GRANULARITIES.findIndex((g) => g.value === editor.granularity),
    ),
  );
  const strategy = $derived(
    STRATEGIES.find((s) => s.value === editor.strategy) ?? STRATEGIES[0],
  );
  const preview = $derived(editor.preview);
  const source = $derived(preview ? previewSource(preview) : null);
  /** The preview was made with the settings on screen. */
  const sameSettings = $derived(
    !!preview &&
      preview.strategy === editor.strategy &&
      preview.granularity === editor.granularity,
  );
  const saved = $derived(editor.savedGroups.length);
  const busy = $derived(editor.generating || editor.accepting);

  function cancel() {
    editor.discardPreview();
    onclose();
  }

  async function accept() {
    if (await editor.accept()) onclose();
  }

  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;
</script>

<div class="field">
  <label for="cluster-strategy">Clustering strategy</label>
  <select
    id="cluster-strategy"
    bind:value={editor.strategy}
    disabled={busy}
    aria-describedby="cluster-strategy-hint"
  >
    {#each STRATEGIES as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
  <p class="hint" id="cluster-strategy-hint">{strategy.hint}</p>
</div>

<div class="field">
  <div class="label-row">
    <label for="cluster-granularity">Cluster granularity</label>
    <span class="value">{GRANULARITIES[level].label}</span>
  </div>
  <input
    id="cluster-granularity"
    type="range"
    min="0"
    max={GRANULARITIES.length - 1}
    step="1"
    value={level}
    aria-valuetext={GRANULARITIES[level].label}
    disabled={busy}
    oninput={(e) => {
      editor.granularity =
        GRANULARITIES[Number((e.target as HTMLInputElement).value)].value;
    }}
  />
</div>

<hr />

<div class="preview-head">
  <h3>
    Generated clusters preview
    {#if source}
      <Badge
        class={['px-2 py-0.5', source.kind === 'fallback' && 'fallback']}
      >
        {source.label}
      </Badge>
    {/if}
  </h3>
  <Button
    variant="secondary"
    disabled={busy || editor.writesBlocked}
    onclick={() => editor.generate(sameSettings)}
  >
    {#if preview}<RefreshCwIcon size="14" aria-hidden="true" />{/if}
    {editor.generating
      ? 'Generating…'
      : preview
        ? sameSettings
          ? 'Regenerate'
          : 'Generate with these settings'
        : 'Generate preview'}
  </Button>
</div>

{#if editor.generateError}
  <Alert
    onclose={() => {
      editor.generateError = null;
    }}
  >
    No preview was generated: {editor.generateError}
  </Alert>
{/if}

{#if editor.generating}
  <p class="status" role="status">Generating groups… nothing is saved yet.</p>
{:else if !preview}
  <p class="empty">
    Pick a strategy and generate a preview. Nothing is saved until you accept
    it.
  </p>
{/if}

{#if preview}
  {#if source?.detail}
    <p class={['source', source.kind]}>{source.detail}</p>
  {/if}
  {#if !sameSettings}
    <p class="hint">
      This preview was made with other settings. Generate again to use the ones
      above.
    </p>
  {/if}
  {#if preview.groups.length === 0}
    <p class="empty">This pull request has no changed files to group.</p>
  {:else}
    <ol class="clusters" aria-label="Generated groups">
      {#each preview.groups as group, index (index)}
        <li>
          <details class="cluster" open={index === 0}>
            <summary>
              <ChevronRightIcon size="14" class="chevron" aria-hidden="true" />
              <span class="name">{group.name}</span>
              <Badge class="px-2 py-0.5 mono">
                {plural(group.files.length, 'file', 'files')}
              </Badge>
              <span class="confidence">{group.confidence}% match confidence</span>
            </summary>
            {#if group.description}
              <p class="description">{group.description}</p>
            {/if}
            <ul class="files">
              {#each group.files as path (path)}
                {@const file = byPath.get(path)}
                <li>
                  <FileIcon size="14" aria-hidden="true" />
                  <span class="path">{path}</span>
                  {#if file}
                    <DiffStats
                      additions={file.additions}
                      deletions={file.deletions}
                    />
                  {/if}
                </li>
              {/each}
            </ul>
          </details>
        </li>
      {/each}
    </ol>
  {/if}
{/if}

{#if editor.previewStale}
  <Alert variant="warning">
    This pull request has new commits, so this preview doesn't match the diff
    on screen. Reload the page to group the current changes.
  </Alert>
{/if}

{#if preview && saved > 0 && !editor.confirmingReplace && !editor.previewStale}
  <Alert variant="warning">
    Accepting replaces the {plural(saved, 'saved review group', 'saved review groups')},
    including any made by hand.
  </Alert>
{/if}

{#if editor.confirmingReplace}
  <div class="confirm" role="alertdialog" aria-labelledby="replace-title">
    <p id="replace-title">
      Replace the {plural(saved, 'saved review group', 'saved review groups')}
      with these {preview?.groups.length ?? 0}?
    </p>
    <div class="confirm-actions">
      <Button
        variant="secondary"
        class="cancel"
        disabled={editor.accepting}
        onclick={() => {
          editor.confirmingReplace = false;
        }}
      >
        Keep current groups
      </Button>
      <Button disabled={editor.accepting} onclick={accept}>
        {editor.accepting ? 'Saving…' : 'Replace groups'}
      </Button>
    </div>
  </div>
{/if}

{#if editor.acceptError}
  <Alert
    onclose={() => {
      editor.acceptError = null;
    }}
  >
    The groups weren't saved: {editor.acceptError} Your current groups are
    unchanged.
  </Alert>
{/if}

<footer class="footer">
  <Button variant="secondary" class="cancel" onclick={cancel}>Cancel</Button>
  <Button
    disabled={!preview ||
      preview.groups.length === 0 ||
      busy ||
      editor.confirmingReplace ||
      editor.writesBlocked ||
      editor.previewStale}
    onclick={accept}
  >
    {editor.accepting && !editor.confirmingReplace
      ? 'Saving…'
      : 'Generate Guided Diff'}
    <ArrowRightIcon size="14" aria-hidden="true" />
  </Button>
</footer>

<style>
  @reference "#app.css";

  .field {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);

    & label {
      font-size: var(--text-sm);
      font-weight: var(--font-weight-semibold);
    }

    & select {
      padding: --spacing(2) --spacing(3);
      border: 1px solid var(--color-card-border-token);
      border-radius: var(--radius-md);
      background-color: var(--color-card-token);
      color: inherit;
      font-size: var(--text-sm);
    }

    & input[type='range'] {
      accent-color: var(--color-focus-token);
    }
  }

  .label-row {
    display: flex;
    justify-content: space-between;
    gap: --spacing(2);
  }

  .value {
    color: var(--color-link-token);
    font-size: var(--text-sm);
  }

  .hint,
  .empty,
  .status,
  .description {
    color: var(--color-muted-token);
    font-size: var(--text-sm);
  }

  hr {
    border: 0;
    border-top: 1px solid var(--color-card-border-token);
  }

  .preview-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(2);

    & h3 {
      display: inline-flex;
      align-items: center;
      gap: --spacing(2);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-bold);
    }

    & :global(.button) {
      gap: --spacing(1.5);
    }
  }

  .preview-head :global(.badge.fallback) {
    --background-color: var(--color-warning-token);
    --text-color: var(--color-on-warning-token);
  }

  .source {
    font-size: var(--text-sm);

    &.fallback {
      color: var(--color-on-warning-token);
    }

    &.model,
    &.directory {
      color: var(--color-muted-token);
    }
  }

  .clusters {
    display: flex;
    flex-direction: column;
    gap: --spacing(3);
  }

  .cluster {
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-lg);
    background-color: var(--color-card-token);

    &[open] {
      border-color: var(--color-focus-token);
    }

    & summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: --spacing(2);
      padding: --spacing(3) --spacing(4);
      list-style: none;
      cursor: pointer;

      &::-webkit-details-marker {
        display: none;
      }

      &:focus-visible {
        outline: 2px solid var(--color-focus-token);
        outline-offset: -2px;
        border-radius: var(--radius-lg);
      }
    }

    & :global(.chevron) {
      transition: rotate 120ms;
    }

    &[open] :global(.chevron) {
      rotate: 90deg;
    }

    & .description {
      padding: 0 --spacing(4) --spacing(2) --spacing(10);
    }
  }

  .name {
    font-size: var(--text-sm);
    font-weight: var(--font-weight-semibold);
  }

  .confidence {
    margin-left: auto;
    color: var(--color-muted-token);
    font-size: var(--text-xs);
  }

  .files {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
    padding: 0 --spacing(4) --spacing(4) --spacing(10);

    & li {
      display: flex;
      align-items: center;
      gap: --spacing(2);
      font-size: var(--text-sm);
    }
  }

  .path {
    flex: 1 1 auto;
    min-width: 0;
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    overflow-wrap: anywhere;
  }

  .confirm {
    display: flex;
    flex-direction: column;
    gap: --spacing(3);
    padding: --spacing(3) --spacing(4);
    border: 1px solid var(--color-on-warning-token);
    border-radius: var(--radius-xl);
    background-color: var(--color-warning-token);
    color: var(--color-on-warning-token);
    font-size: var(--text-sm);
  }

  .confirm-actions,
  .footer {
    display: flex;
    justify-content: flex-end;
    gap: --spacing(2);

    & :global(.button) {
      gap: --spacing(1.5);
    }
  }

  .footer {
    justify-content: space-between;
    padding-top: --spacing(4);
    border-top: 1px solid var(--color-card-border-token);
  }

  /* Outline style for the secondary choice, as in the mock. */
  :is(.footer, .confirm-actions) :global(.button.cancel) {
    --background-color: var(--color-card-token);
    --text-color: var(--color-on-card-token);
    border: 1px solid var(--color-card-border-token);
  }
</style>
