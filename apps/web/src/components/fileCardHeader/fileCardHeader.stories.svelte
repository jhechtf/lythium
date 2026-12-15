<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import FileCardHeader, {
	type FileCardHeaderProps,
} from './fileCardHeader.svelte';

const { Story } = defineMeta({
	component: FileCardHeader,
	args: {
		filename: 'src/api/routes/admin.ts',
		additions: 12,
		deletions: 4,
	},
	tags: ['autodocs'],
});

// The Figma sample (node 26:257).
const sample: FileCardHeaderProps = {
	filename: 'src/api/routes/admin.ts',
	additions: 12,
	deletions: 4,
};
</script>

{#snippet themed(
  scheme: 'light' | 'dark',
  props: FileCardHeaderProps,
  width = '800px',
)}
  <div style:color-scheme={scheme} style:width={width}>
    <FileCardHeader {...props} />
  </div>
{/snippet}

<!-- Theme=Light (node 26:247). -->
<Story name="Light">
  {#snippet template()}{@render themed('light', sample)}{/snippet}
</Story>

<!-- Theme=Dark (node 26:252). -->
<Story name="Dark">
  {#snippet template()}{@render themed('dark', sample)}{/snippet}
</Story>

<!-- Controls playground; the theme follows the inherited `color-scheme`. -->
<Story name="Playground">
  {#snippet template(args)}
    <div style:width="800px"><FileCardHeader {...args} /></div>
  {/snippet}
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

<!-- Zero counts still show both figures. -->
<Story name="Zero counts">
  {#snippet template()}
    {@render themed('light', { filename: 'README.md', additions: 0, deletions: 0 })}
  {/snippet}
</Story>

<!--
  Long paths at a narrow width: the directory truncates first so the file name
  stays readable, and the counts stay visible.
-->
<Story name="Long path, narrow">
  {#snippet template()}
    <div class="flex flex-col gap-2">
      {#each ['light', 'dark'] as const as scheme (scheme)}
        {@render themed(
          scheme,
          {
            filename:
              'packages/api/src/routes/admin/organizations/members/invitations/handlers/resendInvitationEmail.ts',
            additions: 1284,
            deletions: 976,
          },
          '360px',
        )}
      {/each}
    </div>
  {/snippet}
</Story>
