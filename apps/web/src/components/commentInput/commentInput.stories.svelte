<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import { fn } from 'storybook/test';
import CommentInput, { type CommentInputProps } from './commentInput.svelte';

const { Story } = defineMeta({
  component: CommentInput,
  args: { onsubmit: fn() },
  tags: ['autodocs'],
});
</script>

<script lang="ts">
  let draft = $state('');
  let submitted: string[] = $state([]);
</script>

{#snippet themed(scheme: 'light' | 'dark', props: CommentInputProps = {}, width = '406px')}
  <div style:color-scheme={scheme} style:width={width}>
    <CommentInput {...props} />
  </div>
{/snippet}

<!-- Theme=Light (node 26:234). -->
<Story name="Light">
  {#snippet template(args)}{@render themed('light', args)}{/snippet}
</Story>

<!-- Theme=Dark (node 26:240). -->
<Story name="Dark">
  {#snippet template(args)}{@render themed('dark', args)}{/snippet}
</Story>

<!-- Both themes stacked, as in the Figma component set. -->
<Story name="Themes">
  {#snippet template(args)}
    <div class="flex flex-col gap-2">
      {@render themed('light', args)}
      {@render themed('dark', args)}
    </div>
  {/snippet}
</Story>

<!-- A multi-line Markdown draft; the field grows with its content. -->
<Story name="Multiline draft">
  {#snippet template(args)}
    {@render themed('light', {
      ...args,
      value: 'Should we add rate limiting here?\n\n- move the limiter to the router\n- keep `checkPermission` first',
    })}
  {/snippet}
</Story>

<!-- Narrow container. -->
<Story name="Narrow">
  {#snippet template(args)}{@render themed('dark', args, '240px')}{/snippet}
</Story>

<!-- Disabled, e.g. while the caller saves. -->
<Story name="Disabled">
  {#snippet template(args)}
    {@render themed('light', { ...args, disabled: true, value: 'Saving…' })}
  {/snippet}
</Story>

<!-- The caller owns the draft: it keeps the bound value and clears it after a submit. -->
<Story name="Caller-owned draft">
  {#snippet template()}
    <div style:width="406px" class="flex flex-col gap-2">
      <CommentInput
        bind:value={draft}
        onsubmit={(markdown) => {
          submitted = [...submitted, markdown];
          draft = '';
        }}
      />
      {#each submitted as markdown, i (i)}
        <pre class="text-xs whitespace-pre-wrap">{markdown}</pre>
      {/each}
    </div>
  {/snippet}
</Story>
