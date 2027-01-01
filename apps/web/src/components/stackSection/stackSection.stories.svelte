<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import StackSection from './stackSection.svelte';
import { stackSummary } from './stackSection.testdata.ts';

const { Story } = defineMeta({
  component: StackSection,
  args: {
    summary: stackSummary([480, 481, 482], 482, {
      480: { title: 'Define auth permission types' },
      481: {
        title: 'Add permission resolver',
        review_state: 'changes_requested',
      },
      482: { title: 'Refactor auth middleware', review_state: 'in_review' },
    }),
    href: (n: number) => `#${n}`,
  },
  tags: ['autodocs'],
});
</script>

<!-- The Figma "Stack navigation" section, at the width of the PR info panel. -->
<Story name="Themes">
  {#snippet template(args)}
    <div class="flex items-start gap-4">
      <div style="color-scheme: light; width: 280px" class="bg-white">
        <StackSection {...args} />
      </div>
      <div style="color-scheme: dark; width: 280px" class="bg-zinc-900">
        <StackSection {...args} />
      </div>
    </div>
  {/snippet}
</Story>

<!-- Two PRs on the same parent: the second names its parent. -->
<Story
  name="Fork"
  args={{ summary: stackSummary([1, 2, 3], 1, { 3: { parent: 1, base_ref: 'feat/1' } }) }}
/>

<Story name="Collapsed" args={{ open: false }} />
