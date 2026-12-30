<script lang="ts" module>
  import type { MouseEventHandler } from 'svelte/elements';
  import type { Description } from '#lib/review/description.ts';

  export type DescriptionPreviewProps = {
    /** The description; null when the PR has none. */
    description: Description | null;
    /** The description is still loading, or couldn't be loaded. */
    state?: 'loading' | 'ready' | 'failed';
    /** Opens the full description. */
    onopen: MouseEventHandler<HTMLButtonElement>;
  };

  /** More would squeeze out the text. */
  const MAX_THUMBNAILS = 4;
</script>

<script lang="ts">
  import Skeleton from '#components/skeleton/skeleton.svelte';

  let { description, state = 'ready', onopen }: DescriptionPreviewProps =
    $props();
</script>

<!--
  Figma "PR description preview" (node 192:4526). One height in every state, so
  the code below doesn't move when the description arrives.
-->
{#if state === 'loading'}
  <div class="preview">
    <span class="sr-only" role="status">Loading PR description…</span>
    <Skeleton class="h-3 w-1/2" />
  </div>
{:else if description}
  <button
    type="button"
    class="custom preview"
    aria-haspopup="dialog"
    onclick={onopen}
  >
    <span class="text">{description.preview || 'PR description'}</span>
    {#if description.images.length > 0}
      <span class="thumbnails">
        {#each description.images.slice(0, MAX_THUMBNAILS) as src, index (index)}
          <img {src} alt="" referrerpolicy="no-referrer">
        {/each}
      </span>
    {/if}
    <span class="more">Read more</span>
  </button>
{:else}
  <p class="preview">
    {state === 'failed'
      ? 'The PR description could not be loaded.'
      : 'No description provided.'}
  </p>
{/if}

<style>
  @reference "#app.css";

  .preview {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: --spacing(4);
    width: 100%;
    min-height: 55px;
    padding: 10px --spacing(6);
    border-bottom: 1px solid var(--color-card-border-token);
    background-color: var(--color-thread-token);
    color: var(--color-muted-token);
    font-size: var(--text-sm);
    line-height: 20px;
    text-align: left;
  }

  button.preview {
    color: var(--color-secondary-token);
    cursor: pointer;

    &:hover .more {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: -2px;
    }
  }

  .text {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .thumbnails {
    display: flex;
    flex-shrink: 0;
    gap: --spacing(1.5);

    & img {
      width: 50px;
      height: 34px;
      border-radius: var(--radius-sm);
      object-fit: cover;
      object-position: top left;
    }
  }

  .more {
    flex-shrink: 0;
    color: var(--color-link-token);
    font-weight: var(--font-weight-medium);
  }

  @media (max-width: 768px) {
    .thumbnails {
      display: none;
    }
  }
</style>
