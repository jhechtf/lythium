<script lang="ts" module>
  export type DescriptionDrawerProps = {
    open?: boolean;
    /** The PR, e.g. `PR #482 - Refactor auth middleware`. */
    title: string;
    /** The description as GitHub rendered and sanitized it; see `<Markdown>`. */
    html: string;
    /** Called once closed, however that happened. */
    onclose?: () => void;
  };
</script>

<script lang="ts">
  import Markdown from '#components/markdown/markdown.svelte';

  let {
    open = $bindable(false),
    title,
    html,
    onclose,
  }: DescriptionDrawerProps = $props();

  const uid = $props.id();
  let dialog: HTMLDialogElement | undefined = $state();
  // Selecting text and letting go outside the drawer isn't a click outside it.
  let pressedOutside = false;

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });

  // The page behind must not scroll, or the reviewer would lose their place.
  // Not done with `html:has(…)`, which Firefox only supports from 121.
  $effect(() => {
    if (!open) return;
    const { style, clientWidth } = document.documentElement;
    const { overflow, paddingRight } = style;
    // Padding stands in for the scrollbar, so the diff keeps its width.
    style.paddingRight = `${window.innerWidth - clientWidth}px`;
    style.overflow = 'hidden';
    // Also runs when the drawer is removed while open.
    return () => {
      style.overflow = overflow;
      style.paddingRight = paddingRight;
    };
  });
</script>

<!--
  Figma "PR description · 3 drawer open" (node 186:4121). The content stays in
  the page while closed, so images from private repositories load before their
  signed URLs expire.
-->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<!-- biome-ignore lint/a11y/useKeyWithClickEvents: Esc closes a modal dialog from the keyboard -->
<dialog
  bind:this={dialog}
  class="description-drawer"
  aria-labelledby="{uid}-title"
  onpointerdown={(event) => {
    pressedOutside = event.target === dialog;
  }}
  onclick={(event) => {
    // The panel covers the dialog, so only its backdrop is the dialog itself.
    if (pressedOutside && event.target === dialog) dialog?.close();
  }}
  onclose={() => {
    open = false;
    onclose?.();
  }}
>
  <div class="panel">
    <header>
      <div class="titles">
        <h2 id="{uid}-title">PR description</h2>
        <p>{title}</p>
      </div>
      <button
        type="button"
        class="custom close"
        onclick={() => dialog?.close()}
      >
        Close
      </button>
    </header>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users must be able to scroll a long description -->
    <section class="body" aria-label="Description" tabindex="0">
      <Markdown {html} />
    </section>
  </div>
</dialog>

<style>
  @reference "#app.css";

  .description-drawer {
    width: min(680px, 100vw);
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0 0 0 auto;
    padding: 0;
    border: 0;
    border-left: 1px solid var(--color-card-border-token);
    background-color: var(--color-thread-token);
    color: var(--color-on-card-token);

    &::backdrop {
      background-color: rgb(0 0 0 / 0.6);
    }
  }

  .panel {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  header {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(4);
    padding: --spacing(4) --spacing(6);
    border-bottom: 1px solid var(--color-card-border-token);
    background-color: var(--color-canvas-token);
  }

  .titles {
    min-width: 0;

    & p {
      color: var(--color-muted-token);
      font-size: var(--text-ui);
      line-height: 18px;
      overflow-wrap: anywhere;
    }
  }

  h2 {
    font-size: var(--text-base);
    font-weight: var(--font-weight-bold);
    line-height: 24px;
  }

  .close {
    flex-shrink: 0;
    padding: --spacing(1.5) --spacing(3);
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-md);
    background-color: var(--color-thread-token);
    font-size: var(--text-ui);
    font-weight: var(--font-weight-semibold);
    line-height: normal;
    cursor: pointer;

    &:hover {
      background-color: var(--color-selected-token);
    }
  }

  .body {
    flex: 1 1 0;
    min-height: 0;
    padding: --spacing(6);
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .close:focus-visible,
  .body:focus-visible {
    outline: 2px solid var(--color-focus-token);
    outline-offset: -2px;
  }
</style>
