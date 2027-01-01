<script lang="ts" module>
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  export type KeycapProps = HTMLAttributes<HTMLElement> & {
    children: Snippet;
  };
</script>

<script lang="ts">
  let { children, class: className, ...rest }: KeycapProps = $props();
</script>

<!-- Figma "Keyboard shortcut" (node 98:5294): a compact bordered key label. -->
<kbd class={['keycap', className]} {...rest}>{@render children()}</kbd>

<style>
  @reference "#app.css";

  .keycap {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    padding: --spacing(0.5) 5px;
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-sm);
    background-color: var(--color-palette-inset-token);
    color: var(--color-muted-token);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: var(--text-2xs);
    font-weight: var(--font-weight-normal);
    line-height: normal;
    white-space: nowrap;
  }
</style>
