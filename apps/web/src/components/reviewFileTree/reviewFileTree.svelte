<script lang="ts" module>
  import type { TreeNode } from '#lib/review/fileTree.ts';

  export type ReviewFileTreeProps = {
    nodes: TreeNode[];
    /** Path of the highlighted file. */
    selected?: string | null;
    onselect?: (path: string) => void;
  };
</script>

<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import TreeItem from '#components/treeItem/treeItem.svelte';

  let { nodes, selected = null, onselect }: ReviewFileTreeProps = $props();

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
          <TreeItem
            type="folder"
            name={node.name}
            {depth}
            expanded={!collapsed.has(node.path)}
            onclick={() => toggle(node.path)}
          />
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
  ul {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
