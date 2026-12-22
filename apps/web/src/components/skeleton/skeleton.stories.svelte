<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import Skeleton from './skeleton.svelte';

const { Story } = defineMeta({
	component: Skeleton,
	args: {
		class: 'h-3 w-40',
	},
	tags: ['autodocs'],
});
</script>

<!-- Placeholder bars stand in for content while it loads. -->
<Story name="Default" />

<Story name="Text block" asChild>
  <div class="flex w-64 flex-col gap-2" role="status">
    <span class="sr-only">Loading…</span>
    <Skeleton class="h-6 w-2/3" />
    <Skeleton class="w-full" />
    <Skeleton class="w-5/6" />
  </div>
</Story>
