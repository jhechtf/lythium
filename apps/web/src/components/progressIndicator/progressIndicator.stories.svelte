<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import ProgressIndicator from './progressIndicator.svelte';

const { Story } = defineMeta({
	component: ProgressIndicator,
	args: {
		reviewed: 3,
		total: 7,
	},
	argTypes: {
		reviewed: { control: { type: 'number', min: 0, step: 1 } },
		total: { control: { type: 'number', min: 0, step: 1 } },
	},
	tags: ['autodocs'],
});

const themes = ['light', 'dark'] as const;
const samples = [
	[0, 7],
	[3, 7],
	[7, 7],
	[0, 0],
] as const;
</script>

<!-- Partially reviewed: the fill is proportional to reviewed / total. -->
<Story name="Default" />

<!-- Nothing reviewed yet: empty track. -->
<Story name="Empty" args={{ reviewed: 0, total: 7 }} />

<!-- Every group reviewed: full track. -->
<Story name="Complete" args={{ reviewed: 7, total: 7 }} />

<!-- No groups yet (initial 0/0 state): empty track. -->
<Story name="No groups" args={{ reviewed: 0, total: 0 }} />

<!-- Light and Dark themes, with `color-scheme` forced per column. -->
<Story name="Matrix">
  {#snippet template()}
    <div class="flex gap-4">
      {#each themes as theme (theme)}
        <div
          class="flex flex-col gap-3 rounded p-4 {theme === 'dark' ? 'bg-zinc-900' : 'bg-white'}"
          style:color-scheme={theme}
        >
          {#each samples as [reviewed, total] (`${reviewed}/${total}`)}
            <ProgressIndicator {reviewed} {total} />
          {/each}
        </div>
      {/each}
    </div>
  {/snippet}
</Story>
