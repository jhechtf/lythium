<script lang="ts" module>
  import type { ShortcutHint } from '#components/shortcutHints/shortcutHints.svelte';

  export type ShortcutHelpProps = {
    open?: boolean;
    /** Every shortcut on the page, in the order to list them. */
    shortcuts: readonly ShortcutHint[];
  };
</script>

<script lang="ts">
  import { XIcon } from 'lucide-svelte';
  import Keycap from '#components/keycap/keycap.svelte';

  let { open = $bindable(false), shortcuts }: ShortcutHelpProps = $props();

  let dialog: HTMLDialogElement | undefined = $state();

  // A modal dialog: Esc closes it and focus goes back where it was.
  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  class="shortcut-help"
  aria-labelledby="shortcut-help-title"
  onclose={() => {
    open = false;
  }}
>
  <header>
    <h2 id="shortcut-help-title">Keyboard shortcuts</h2>
    <button
      type="button"
      class="custom close"
      aria-label="Close"
      onclick={() => dialog?.close()}
    >
      <XIcon size={16} aria-hidden="true" />
    </button>
  </header>
  <dl>
    {#each shortcuts as shortcut (shortcut.label)}
      <div>
        <dt><Keycap>{shortcut.keys}</Keycap></dt>
        <dd>{shortcut.label}</dd>
      </div>
    {/each}
  </dl>
</dialog>

<style>
  @reference "#app.css";

  .shortcut-help {
    width: min(--spacing(100), calc(100vw - --spacing(8)));
    margin: auto;
    padding: --spacing(4) --spacing(5);
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-xl);
    background-color: var(--color-palette-token);
    color: var(--color-on-card-token);

    &::backdrop {
      background-color: rgb(0 0 0 / 0.45);
    }
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(4);
    margin-bottom: --spacing(3);
  }

  h2 {
    font-size: var(--text-base);
    font-weight: var(--font-weight-semibold);
  }

  .close {
    padding: --spacing(1);
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--color-muted-token);
    cursor: pointer;

    &:hover {
      color: var(--color-on-card-token);
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 2px;
    }
  }

  dl {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
  }

  dl > div {
    display: grid;
    grid-template-columns: --spacing(24) 1fr;
    align-items: center;
    gap: --spacing(3);
    font-size: var(--text-sm);
  }

  dd {
    color: var(--color-secondary-token);
  }
</style>
