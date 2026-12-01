<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import DiffLine, { type DiffLineProps } from './diffLine.svelte';

const { Story } = defineMeta({
	component: DiffLine,
	args: {
		type: 'added',
		oldNumber: 18,
		newNumber: 18,
		code: '  if (!requirePermission(req, Permission.VIEW_METRICS)) {',
	},
	argTypes: {
		type: {
			control: 'inline-radio',
			options: ['added', 'removed', 'context'],
		},
	},
	tags: ['autodocs'],
});

// The Figma sample rows (node 26:112), numbers exactly as drawn there.
const samples = {
	added: {
		type: 'added',
		oldNumber: 18,
		newNumber: 18,
		code: '  if (!requirePermission(req, Permission.VIEW_METRICS)) {',
	},
	removed: {
		type: 'removed',
		oldNumber: 18,
		newNumber: null,
		code: '  if (!req.user || !req.user.isAdmin) {',
	},
	context: {
		type: 'context',
		oldNumber: 18,
		newNumber: 18,
		code: "  router.get('/metrics', async (req, res) => {",
	},
} satisfies Record<string, DiffLineProps>;
</script>

{#snippet themed(scheme: 'light' | 'dark', props: DiffLineProps)}
  <div style:color-scheme={scheme} style:width="800px">
    <DiffLine {...props} />
  </div>
{/snippet}

<!-- Type=Added, Theme=Light (node 26:64). -->
<Story name="Added Light">
  {#snippet template()}{@render themed('light', samples.added)}{/snippet}
</Story>

<!-- Type=Added, Theme=Dark (node 26:72). -->
<Story name="Added Dark">
  {#snippet template()}{@render themed('dark', samples.added)}{/snippet}
</Story>

<!-- Type=Removed, Theme=Light (node 26:80). -->
<Story name="Removed Light">
  {#snippet template()}{@render themed('light', samples.removed)}{/snippet}
</Story>

<!-- Type=Removed, Theme=Dark (node 26:88). -->
<Story name="Removed Dark">
  {#snippet template()}{@render themed('dark', samples.removed)}{/snippet}
</Story>

<!-- Type=Context, Theme=Light (node 26:96). -->
<Story name="Context Light">
  {#snippet template()}{@render themed('light', samples.context)}{/snippet}
</Story>

<!-- Type=Context, Theme=Dark (node 26:104). -->
<Story name="Context Dark">
  {#snippet template()}{@render themed('dark', samples.context)}{/snippet}
</Story>

<!-- Controls playground; the theme follows the inherited `color-scheme`. -->
<Story name="Playground">
  {#snippet template(args)}
    <div style:width="800px"><DiffLine {...args} /></div>
  {/snippet}
</Story>

<!-- All six variants stacked, as in the Figma component set. -->
<Story name="Matrix">
  {#snippet template()}
    <div class="flex flex-col">
      {#each Object.values(samples) as sample (sample.type)}
        {#each ['light', 'dark'] as const as scheme (scheme)}
          {@render themed(scheme, sample)}
        {/each}
      {/each}
    </div>
  {/snippet}
</Story>

<!-- Long lines clip at the row edge instead of wrapping. -->
<Story name="Long line">
  {#snippet template()}
    {@render themed('light', {
      type: 'context',
      oldNumber: 1024,
      newNumber: 1031,
      code: "    const result = await fetch('/api/repos/' + owner + '/' + repo + '/pulls/' + number + '/files?per_page=100&page=' + page, { headers });",
    })}
  {/snippet}
</Story>
