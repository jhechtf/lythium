<script lang="ts" module>
import type { ClassValue } from 'svelte/elements';

export type SidebarItemStatus = 'reviewed' | 'current' | 'pending';

export type SidebarItemProps = {
	/** Review state of the group: drives the indicator, colors and `aria-current`. */
	status?: SidebarItemStatus;
	/** Group label. */
	label: string;
	/** Number shown in the count badge (0 is rendered). */
	count: number;
	/**
	 * The reviewer's mark on a `current` group: shows the reviewed check
	 * while the row stays highlighted as current.
	 */
	reviewed?: boolean;
	class?: ClassValue;
	onclick?: (event: MouseEvent) => void;
};

const statusText: Record<SidebarItemStatus, string> = {
	reviewed: 'Reviewed',
	current: 'Current',
	pending: 'Pending',
};
</script>

<script lang="ts">
  import Badge from '#components/badge/badge.svelte';

  let {
    status = 'pending',
    label,
    count,
    reviewed = false,
    class: className,
    onclick,
  }: SidebarItemProps = $props();

  const checked = $derived(
    status === 'reviewed' || (status === 'current' && reviewed),
  );
  const srText = $derived(
    status === 'current' && reviewed ? 'Current, reviewed' : statusText[status],
  );
</script>

<!--
  Figma "Sidebar Item" (node 26:61): Status=Reviewed/Current/Pending x
  Theme=Light/Dark. The theme is the inherited `color-scheme` (via
  `light-dark()`); force it on an ancestor, as Badge/Button do.
-->
<button
  type="button"
  class={["sidebar-item custom", className]}
  data-status={status}
  aria-current={status === 'current' ? 'true' : undefined}
  {onclick}
>
  <span class="sidebar-item__status" aria-hidden="true">
    {#if checked}
      <span class="sidebar-item__check">✓</span>
    {:else if status === 'current'}
      <svg class="sidebar-item__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" aria-hidden="true" focusable="false">
        <rect x="1" y="1" width="18" height="18" rx="9" stroke="currentColor" stroke-width="2" />
        <circle cx="10" cy="10" r="4" fill="currentColor" />
      </svg>
    {:else}
      <span class="sidebar-item__ring"></span>
    {/if}
  </span>
  <span class="sidebar-item__label">{label}</span>
  <span class="sidebar-item__sr">{srText}</span>
  <span class="sidebar-item__badge">
    <Badge>{count}</Badge>
  </span>
</button>

<style>
  .sidebar-item {
    --si-label: var(--color-muted-token);
    --si-ring-bg: var(--color-thread-token);
    --si-ring-border: light-dark(#cbd5e1, #484f58);
    --si-current-bg: light-dark(#eff6ff, #1f2937);
    --si-current-border: var(--color-card-border-token);
    --si-current-text: var(--color-link-token);
    --si-focus: light-dark(var(--color-blue-500), var(--color-blue-400));

    display: flex;
    box-sizing: border-box;
    width: 100%;
    align-items: center;
    gap: 12px;
    /* 1px transparent border on every status so Current does not shift layout. */
    padding: 12px 15px;
    border: 1px solid transparent;
    border-radius: var(--radius-lg);
    background-color: transparent;
    color: var(--si-label);
    font-family: Geist, ui-sans-serif, system-ui, sans-serif;
    font-size: var(--text-sm);
    font-weight: var(--font-weight-medium);
    line-height: normal;
    text-align: left;
    cursor: pointer;
  }

  .sidebar-item:focus-visible {
    outline: 2px solid var(--si-focus);
    outline-offset: 2px;
  }

  .sidebar-item[data-status="current"] {
    background-color: var(--si-current-bg);
    border-color: var(--si-current-border);
    color: var(--si-current-text);
  }

  .sidebar-item__status {
    display: inline-flex;
    flex-shrink: 0;
    width: 20px;
    height: 20px;
  }

  .sidebar-item__icon {
    display: block;
    width: 20px;
    height: 20px;
    color: light-dark(#2563eb, #2188ff);
  }

  .sidebar-item__check {
    display: inline-flex;
    width: 20px;
    height: 20px;
    align-items: center;
    justify-content: center;
    border-radius: 10px;
    background-color: #22c55e;
    color: #fff;
    font-size: var(--text-xs);
    font-weight: var(--font-weight-semibold);
    line-height: 1;
  }

  .sidebar-item__ring {
    box-sizing: border-box;
    width: 20px;
    height: 20px;
    border: 2px solid var(--si-ring-border);
    border-radius: 10px;
    background-color: var(--si-ring-bg);
  }

  .sidebar-item__label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sidebar-item__badge {
    display: inline-flex;
    flex-shrink: 0;
    --background-color: light-dark(#f1f5f9, #161b22);
    --text-color: light-dark(#475569, #fff);
  }

  .sidebar-item[data-status="current"] .sidebar-item__badge {
    --background-color: light-dark(#f1f5f9, #2188ff);
  }

  .sidebar-item__sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
