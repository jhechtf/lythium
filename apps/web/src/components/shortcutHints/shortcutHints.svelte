<script lang="ts" module>
  import type { NavFocus } from '#lib/review/reviewNavigator.svelte.ts';

  export type ShortcutHint = {
    /** The keys as shown, e.g. `J / K`. */
    keys: string;
    label: string;
  };

  export type ShortcutHintsProps = {
    hints: readonly ShortcutHint[];
    /** The keyboard cursor's file and line; nothing is shown without one. */
    focus?: NavFocus | null;
  };
</script>

<script lang="ts">
  import Keycap from '#components/keycap/keycap.svelte';

  let { hints, focus = null }: ShortcutHintsProps = $props();

  const name = (path: string) => path.slice(path.lastIndexOf('/') + 1);
</script>

<!--
  Figma "Shortcut hints" (node 98:5292) and "Current focus" (node 98:5313): a
  thin strip under the review header, with the cursor's place at the right.
-->
<div class="shortcut-hints">
  <ul aria-label="Keyboard shortcuts">
    {#each hints as hint (hint.label)}
      <li>
        <Keycap>{hint.keys}</Keycap>
        <span>{hint.label}</span>
      </li>
    {/each}
  </ul>
  <p class="focus" role="status" aria-live="polite">
    {#if focus}
      <span class="dot" aria-hidden="true"></span>
      <span title={focus.path}>
        Focus: {name(focus.path)}{focus.line !== null ? ` · line ${focus.line}` : ''}
      </span>
    {/if}
  </p>
</div>

<style>
  @reference "#app.css";

  .shortcut-hints {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(1) --spacing(5);
    padding: --spacing(1.5) --spacing(6);
    border-bottom: 1px solid var(--color-card-border-token);
    background-color: var(--color-card-token);
    color: var(--color-secondary-token);
    font-size: var(--text-2xs);
  }

  ul {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: --spacing(1) --spacing(5);
  }

  li {
    display: flex;
    align-items: center;
    gap: --spacing(1.5);
    white-space: nowrap;
  }

  .focus {
    display: flex;
    align-items: center;
    gap: --spacing(1.5);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .dot {
    flex-shrink: 0;
    width: --spacing(1);
    height: --spacing(1);
    border-radius: 50%;
    background-color: var(--color-focus-token);
  }

  @media (max-width: 768px) {
    .shortcut-hints {
      display: none;
    }
  }
</style>
