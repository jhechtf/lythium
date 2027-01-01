<script lang="ts" module>
  import type { ContextEntry } from '@lythium/api/types';
  import type { ContextBrowser } from '#lib/review/contextBrowser.svelte.ts';

  export type ContextTreeProps = {
    browser: ContextBrowser;
    /** Full paths of the files the PR changes; they open their diff instead. */
    changed: ReadonlySet<string>;
    /** The changed file highlighted in the changed-files tree. */
    selected?: string | null;
    onchanged: (path: string) => void;
    onopen: (entry: ContextEntry) => void;
  };
</script>

<script lang="ts">
  import TreeItem from '#components/treeItem/treeItem.svelte';

  let {
    browser,
    changed,
    selected = null,
    onchanged,
    onopen,
  }: ContextTreeProps = $props();

  const KIND_TAG: Record<string, string> = {
    symlink: 'Link',
    submodule: 'Submodule',
  };
</script>

{#snippet folder(path: string, depth: number)}
  {@const load = browser.folders.get(path)}
  {#if !load || load.state === 'loading'}
    <p class="status" role="status" style="padding-left: {12 + depth * 12}px">
      Loading…
    </p>
  {:else if load.state === 'error'}
    <div class="error" role="alert" style="padding-left: {12 + depth * 12}px">
      <p>{load.error.message}</p>
      {#if load.error.code !== 'stale_head'}
        <button
          type="button"
          class="custom link"
          onclick={() => browser.loadFolder(path)}
        >
          Try again
        </button>
      {/if}
    </div>
  {:else if load.data.entries.length === 0}
    <p class="status" style="padding-left: {12 + depth * 12}px">
      This folder is empty.
    </p>
  {:else}
    <ul>
      {#each load.data.entries as entry (entry.path)}
        <li>
          {#if entry.type === 'dir'}
            <TreeItem
              type="folder"
              name={entry.name}
              {depth}
              expanded={browser.expanded.has(entry.path)}
              onclick={() => browser.toggle(entry.path)}
            />
            {#if browser.expanded.has(entry.path)}
              {@render folder(entry.path, depth + 1)}
            {/if}
          {:else if changed.has(entry.path)}
            <!-- A changed file opens its diff, never the unchanged view. -->
            <TreeItem
              name={entry.name}
              {depth}
              selected={entry.path === selected}
              onclick={() => onchanged(entry.path)}
            >
              <span class="tag changed">Changed</span>
            </TreeItem>
          {:else}
            <TreeItem
              name={entry.name}
              {depth}
              selected={browser.open?.path === entry.path}
              onclick={() => onopen(entry)}
            >
              {#if KIND_TAG[entry.type]}
                <span class="tag">{KIND_TAG[entry.type]}</span>
              {/if}
            </TreeItem>
          {/if}
        </li>
      {/each}
    </ul>
    {#if load.data.truncated}
      <p class="status" style="padding-left: {12 + depth * 12}px">
        GitHub lists only the first 1,000 entries of this folder.
      </p>
    {/if}
  {/if}
{/snippet}

<section class="context" aria-labelledby="context-files-label">
  <p class="label" id="context-files-label">Unchanged files</p>
  {#if browser.root === null}
    <p class="hint">
      Open files this pull request didn’t change, to read code the diff refers
      to.
    </p>
    <button type="button" class="custom link" onclick={() => browser.browse('')}>
      Browse repository root
    </button>
  {:else}
    <p class="where">
      Browsing
      <code>{browser.root === '' ? 'repository root' : browser.root}</code>
    </p>
    <div class="actions">
      {#if browser.root !== ''}
        <button
          type="button"
          class="custom link"
          onclick={() => browser.browse('')}
        >
          Browse repository root
        </button>
      {/if}
      <button
        type="button"
        class="custom link"
        onclick={() => browser.stopBrowsing()}
      >
        Stop browsing
      </button>
    </div>
    {@render folder(browser.root, 0)}
  {/if}
</section>

<style>
  @reference "#app.css";

  .context {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
    margin-top: --spacing(6);
    padding-top: --spacing(4);
    border-top: 1px solid var(--color-card-border-token);
  }

  .label {
    color: var(--color-subtle-token);
    font-size: var(--text-xs);
    font-weight: var(--font-weight-bold);
    text-transform: uppercase;
  }

  .hint,
  .where,
  .status {
    color: var(--color-muted-token);
    font-size: var(--text-xs);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .where code {
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--color-on-card-token);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: --spacing(1) --spacing(3);
  }

  .link {
    align-self: flex-start;
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-link-token);
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 2px;
    }
  }

  .error {
    display: flex;
    flex-direction: column;
    gap: --spacing(1);
    color: var(--color-danger-token);
    font-size: var(--text-xs);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .tag {
    padding: 1px 4px;
    border-radius: var(--radius-sm);
    background-color: light-dark(var(--color-slate-100), #21262d);
    color: var(--color-muted-token);
    font-size: var(--text-2xs);
    font-weight: var(--font-weight-semibold);
  }

  .tag.changed {
    background-color: light-dark(#eff6ff, #1f2937);
    color: var(--color-link-token);
  }
</style>
