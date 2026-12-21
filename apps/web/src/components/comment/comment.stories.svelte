<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import Comment, { type CommentProps } from './comment.svelte';

// The Figma sample (node 26:233).
const sample: CommentProps = {
	author: 'Marcus Lee',
	timestamp: '2 hours ago',
	body: 'Should we add rate limiting here before the permission check?',
};

const { Story } = defineMeta({
	component: Comment,
	args: sample,
	tags: ['autodocs'],
});
</script>

{#snippet themed(scheme: 'light' | 'dark', props: CommentProps, width = '475px')}
  <div style:color-scheme={scheme} style:width={width}>
    <Comment {...props} />
  </div>
{/snippet}

<!-- Theme=Light (node 26:219). -->
<Story name="Light">
  {#snippet template()}{@render themed('light', sample)}{/snippet}
</Story>

<!-- Theme=Dark (node 26:226). -->
<Story name="Dark">
  {#snippet template()}{@render themed('dark', sample)}{/snippet}
</Story>

<!-- Both themes stacked, as in the Figma component set. -->
<Story name="Themes">
  {#snippet template()}
    <div class="flex flex-col gap-2">
      {@render themed('light', sample)}
      {@render themed('dark', sample)}
    </div>
  {/snippet}
</Story>

<!-- With an avatar image and a long body that wraps. -->
<Story name="Avatar and long body">
  {#snippet template()}
    {@render themed('light', {
      author: 'octocat',
      avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
      timestamp: 'yesterday',
      body: 'This handler runs before the permission check, so an unauthenticated caller can still trigger the expensive lookup. Could we move the rate limiter up to the router level instead?\n\nHappy to pair on it.',
    })}
  {/snippet}
</Story>

<!-- Controls playground; the theme follows the inherited `color-scheme`. -->
<Story name="Playground">
  {#snippet template(args)}
    <div style:width="475px"><Comment {...args} /></div>
  {/snippet}
</Story>
