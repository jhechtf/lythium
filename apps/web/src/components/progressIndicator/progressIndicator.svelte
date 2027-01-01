<script lang="ts" module>
import type { ClassValue } from 'svelte/elements';

export type ProgressIndicatorProps = {
	/** Number of review groups already reviewed. */
	reviewed: number;
	/** Total number of review groups (0 renders an empty track). */
	total: number;
	class?: ClassValue;
};

/** Coerce to a finite, non-negative integer (NaN/Infinity/negatives → 0). */
function toCount(value: number): number {
	return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}
</script>

<script lang="ts">
  let { reviewed, total, class: className }: ProgressIndicatorProps = $props();

  // Clamp reviewed to [0, total] so the text always matches the bar.
  const safeTotal = $derived(toCount(total));
  const safeReviewed = $derived(Math.min(toCount(reviewed), safeTotal));
  const percent = $derived(
    safeTotal === 0 ? 0 : (safeReviewed / safeTotal) * 100,
  );
</script>

<!--
  Figma "Progress Indicator" (node 26:297): Theme=Light/Dark. The theme is
  the inherited `color-scheme` (via `light-dark()`); force it on an ancestor.
  The fill is count-driven (reviewed / total). The text carries the value;
  the bar is decorative.
-->
<div
  class={["progress-indicator", className]}
  data-reviewed={safeReviewed}
  data-total={safeTotal}
>
  <span class="progress-indicator__text">{safeReviewed} of {safeTotal} groups reviewed</span>
  <span class="progress-indicator__track" aria-hidden="true">
    <span class="progress-indicator__fill" style:width="{percent}%"></span>
  </span>
</div>

<style>
  .progress-indicator {
    --pi-text: var(--color-muted-token);
    --pi-track: var(--color-card-border-token);
    --pi-fill: #22c55e;

    display: inline-flex;
    align-items: center;
    gap: 12px;
    color: var(--pi-text);
    font-family: Geist, ui-sans-serif, system-ui, sans-serif;
    font-size: var(--text-ui);
    font-weight: var(--font-weight-normal);
    line-height: normal;
    white-space: nowrap;
  }

  .progress-indicator__track {
    display: block;
    flex-shrink: 0;
    width: 42px;
    height: 6px;
    overflow: hidden;
    border-radius: 3px;
    background-color: var(--pi-track);
  }

  .progress-indicator__fill {
    display: block;
    height: 100%;
    border-radius: 3px;
    background-color: var(--pi-fill);
  }
</style>
