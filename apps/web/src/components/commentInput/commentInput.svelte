<script lang="ts" module>
import type { ClassValue } from 'svelte/elements';

export const COMMENT_INPUT_PLACEHOLDER =
  'Leave a review comment or ask a question about this file...';

export type CommentInputProps = {
  /**
   * Markdown source in the field. Bindable, so the caller owns drafts: the
   * component never clears or persists it.
   */
  value?: string;
  /** Accessible name for the field (there is no visible label). */
  label?: string;
  placeholder?: string;
  /** Helper text under the field, also announced as its description. */
  hint?: string;
  /** Text of the submit button. */
  submitLabel?: string;
  /** Disables the field and the button, e.g. while the caller is saving. */
  disabled?: boolean;
  /** Optional name for the textarea, for native form handling. */
  name?: string;
  /**
   * Called with the unmodified Markdown source when a non-blank comment is
   * submitted. Whitespace-only input is never sent. The component does not
   * clear the field; reset `value` from the caller once the comment is saved.
   */
  onsubmit?: (markdown: string) => void;
  class?: ClassValue;
};
</script>

<script lang="ts">
  import Button from '#components/button/button.svelte';

  let {
    value = $bindable(''),
    label = 'Review comment',
    placeholder = COMMENT_INPUT_PLACEHOLDER,
    hint = 'Markdown supported',
    submitLabel = 'Add comment',
    disabled = false,
    name,
    onsubmit,
    class: className,
  }: CommentInputProps = $props();

  const id = $props.id();
  let field: HTMLTextAreaElement | undefined = $state();

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (disabled) return;
    if (value.trim() === '') {
      field?.focus();
      return;
    }
    onsubmit?.(value);
  }
</script>

<!--
  Figma "Comment Input" (node 26:246): Theme=Light (26:234) / Theme=Dark (26:240)
  collapsed onto light-dark(); the theme follows the inherited `color-scheme`.
  The field grows with its content instead of keeping the one-line sample height.
-->
<form class={['comment-input', className]} onsubmit={submit} novalidate>
  <textarea
    bind:this={field}
    bind:value
    class="field"
    id={`${id}-field`}
    {name}
    rows="1"
    aria-label={label}
    aria-describedby={hint ? `${id}-hint` : undefined}
    {placeholder}
    {disabled}
  ></textarea>
  <div class="actions">
    {#if hint}
      <span class="hint" id={`${id}-hint`}>{hint}</span>
    {/if}
    <Button type="submit" variant="secondary" class="submit" {disabled}>
      {submitLabel}
    </Button>
  </div>
</form>

<style>
  .comment-input {
    /* Figma colors mapped onto the shared Tailwind palette tokens. */
    --ci-bg: light-dark(var(--color-slate-50), var(--color-zinc-950));
    /* Dark has a 1px border; Light keeps a transparent one so both themes share geometry. */
    --ci-border: light-dark(transparent, var(--color-zinc-800));
    --ci-text: light-dark(var(--color-slate-900), var(--color-slate-300));
    /* Placeholder and hint: muted, but at least 4.5:1 on the composer background. */
    --ci-muted: light-dark(var(--color-slate-500), var(--color-zinc-400));
    --ci-focus: var(--ci-text);

    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: calc(var(--spacing) * 2);
    width: 100%;
    min-width: 0;
    margin: 0;
    padding: calc(var(--spacing) * 3) calc(var(--spacing) * 4);
    border: 1px solid var(--ci-border);
    border-radius: var(--radius-lg);
    background-color: var(--ci-bg);
    font-family: Geist, ui-sans-serif, system-ui, sans-serif;
    line-height: normal;

    /* The field has no box of its own, so the whole composer shows keyboard focus. */
    &:has(.field:focus-visible) {
      outline: 2px solid var(--ci-focus);
      outline-offset: 2px;
    }
  }

  .field {
    box-sizing: border-box;
    display: block;
    width: 100%;
    min-width: 0;
    min-height: 18px;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ci-text);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: var(--font-weight-normal);
    /* Figma's "normal" for Geist 14px; pinned so the resting field is one 18px row. */
    line-height: 18px;
    overflow-wrap: anywhere;
    resize: none;
    field-sizing: content;

    /* One row, as in the Figma sample; a long placeholder is clipped, not wrapped. */
    &::placeholder {
      overflow: hidden;
      color: var(--ci-muted);
      white-space: nowrap;
      text-overflow: ellipsis;
      opacity: 1;
    }

    &:focus {
      outline: none;
    }

    &:disabled {
      cursor: not-allowed;
    }
  }

  /* Without field-sizing, keep a few rows visible and let people resize. */
  @supports not (field-sizing: content) {
    .field {
      min-height: calc(18px * 3);
      resize: vertical;
    }
  }

  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: calc(var(--spacing) * 2);
    min-width: 0;
  }

  /* Figma's 11px/14px hint is smaller than any text token, so it stays pinned. */
  .hint {
    min-width: 0;
    color: var(--ci-muted);
    font-size: 11px;
    font-weight: var(--font-weight-normal);
    line-height: 14px;
  }

  .actions :global(.button.submit) {
    flex-shrink: 0;
    margin-inline-start: auto;
    /* Figma's "normal" for Geist 13px; pinned so the button is 29px tall. */
    line-height: 17px;
  }
</style>
