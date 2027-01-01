<script lang="ts" module>
// Geist Mono SemiBold (Latin subsets ship per unicode-range, loaded on demand).
import '@fontsource/geist-mono/600.css';
import type { Snippet } from 'svelte';
import type { ClassValue } from 'svelte/elements';

export type FileCardHeaderProps = {
	/** File path shown on the left, e.g. `src/api/routes/admin.ts`. */
	filename: string;
	/** Lines added in this file. */
	additions?: number;
	/** Lines removed from this file. */
	deletions?: number;
	/** Controls shown after the counts, such as the Viewed checkbox. */
	end?: Snippet;
	class?: ClassValue;
};

/** Split a path into its directory prefix (with trailing `/`) and base name. */
function splitPath(path: string): [dir: string, base: string] {
	const slash = path.lastIndexOf('/');
	return slash === -1
		? ['', path]
		: [path.slice(0, slash + 1), path.slice(slash + 1)];
}
</script>

<script lang="ts">
  import DiffStats from '#components/diffStats/diffStats.svelte';

  let {
    filename,
    additions = 0,
    deletions = 0,
    end,
    class: className,
  }: FileCardHeaderProps = $props();

  const [dir, base] = $derived(splitPath(filename));
</script>

<!--
  Figma "File Card Header" (node 26:257): Theme=Light (26:247) / Theme=Dark (26:252)
  collapsed onto light-dark(); the theme follows the inherited `color-scheme`.
  Long paths truncate the directory first so the file name stays readable, and
  the counts never shrink.
-->
<div class={["file-card-header", className]}>
  <span class="path" title={filename}>
    {#if dir}<span class="dir">{dir}</span>{/if}<span class="base">{base}</span>
  </span>
  <DiffStats {additions} {deletions} class="stats" />
  {@render end?.()}
</div>

<style>
  @reference "#app.css";

  .file-card-header {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(4);
    width: 100%;
    min-width: 0;
    padding: 12px 16px;
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-lg);
    background-color: light-dark(#f8fafc, #161b22);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: var(--text-ui);
    /* Figma's "normal" for Geist Mono 13px; pinned so the header is 43px tall. */
    line-height: 17px;
  }

  .path {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    color: var(--color-on-card-token);
    font-weight: var(--font-weight-semibold);
    white-space: pre;
  }

  .dir,
  .base {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* The directory gives way first; the base name only truncates once it alone overflows. */
  .dir {
    flex: 0 1 auto;
    min-width: 0;
  }

  .base {
    flex: 0 0 auto;
    max-width: 100%;
  }

  .file-card-header :global(.stats) {
    flex-shrink: 0;
  }
</style>
