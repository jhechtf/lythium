<script lang="ts" module>
  import type { TreeNode } from '#lib/review/fileTree.ts';

  export type ReviewFileTreeProps = {
    nodes: TreeNode[];
    /** Path of the highlighted file. */
    selected?: string | null;
    onselect?: (path: string) => void;
    /** With it, each folder gets a button to browse its unchanged files too. */
    onbrowse?: (folderPath: string) => void;
  };
</script>

<script lang="ts">
  import { FolderSearchIcon } from 'lucide-svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import TreeItem from '#components/treeItem/treeItem.svelte';

  let {
    nodes,
    selected = null,
    onselect,
    onbrowse,
  }: ReviewFileTreeProps = $props();

  // Keyed by the folder's full path, not its label, which may span folders.
  const collapsed = new SvelteSet<string>();

  function toggle(path: string) {
    if (!collapsed.delete(path)) collapsed.add(path);
  }
</script>

{#snippet list(items: TreeNode[], depth: number)}
  <ul>
    {#each items as node (`${node.type}:${node.path}`)}
      <li>
        {#if node.type === 'folder'}
          <div class="folder-row">
            <TreeItem
              type="folder"
              name={node.name}
              {depth}
              expanded={!collapsed.has(node.path)}
              onclick={() => toggle(node.path)}
            />
            {#if onbrowse}
              <button
                type="button"
                class="custom browse"
                aria-label="Browse all files in {node.path}"
                title="Browse all files in {node.path}"
                onclick={() => onbrowse(node.path)}
              >
                <FolderSearchIcon size={14} aria-hidden="true" />
              </button>
            {/if}
          </div>
          {#if !collapsed.has(node.path)}
            {@render list(node.children, depth + 1)}
          {/if}
        {:else}
          <TreeItem
            name={node.name}
            {depth}
            selected={node.path === selected}
            onclick={() => onselect?.(node.path)}
          />
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<!-- Figma "sidebar-items-scroll-sim" (node 21:493), built from Tree Item. -->
{@render list(nodes, 0)}

<style>
  @reference "#app.css";

  .folder-row {
    display: flex;
    align-items: center;
    gap: 2px;

    & :global(.tree-item) {
      flex: 1 1 0;
      min-width: 0;
    }
  }

  .browse {
    display: inline-flex;
    flex-shrink: 0;
    padding: --spacing(1);
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--color-subtle-token);
    cursor: pointer;

    &:hover {
      background-color: light-dark(var(--color-slate-100), #1c2128);
      color: var(--color-on-card-token);
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: -2px;
    }
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
