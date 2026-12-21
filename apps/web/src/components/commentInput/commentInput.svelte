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
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    min-width: 0;
    margin: 0;
    padding: 12px 16px;
    /* Dark has a 1px border; Light keeps a transparent one so both themes share geometry. */
    border: 1px solid light-dark(transparent, #21262d);
    border-radius: 8px;
    background-color: light-dark(#f8fafc, #0f1115);
    font-family: Geist, ui-sans-serif, system-ui, sans-serif;
    line-height: normal;

    /* The field has no box of its own, so the whole composer shows keyboard focus. */
    &:has(.field:focus-visible) {
      outline: 2px solid light-dark(#0f172a, #c9d1d9);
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
    color: light-dark(#0f172a, #c9d1d9);
    font: inherit;
    font-size: 14px;
    font-weight: 400;
    /* Figma's "normal" for Geist 14px; pinned so the resting field is one 18px row. */
    line-height: 18px;
    overflow-wrap: anywhere;
    resize: none;
    field-sizing: content;

    /* One row, as in the Figma sample; a long placeholder is clipped, not wrapped. */
    &::placeholder {
      overflow: hidden;
      color: light-dark(#94a3b8, #484f58);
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
    gap: 8px;
    min-width: 0;
  }

  .hint {
    min-width: 0;
    color: light-dark(#94a3b8, #484f58);
    font-size: 11px;
    font-weight: 400;
    line-height: 14px;
  }

  .actions :global(.button.submit) {
    flex-shrink: 0;
    margin-inline-start: auto;
    /* Figma's "normal" for Geist 13px; pinned so the button is 29px tall. */
    line-height: 17px;
  }
</style>
