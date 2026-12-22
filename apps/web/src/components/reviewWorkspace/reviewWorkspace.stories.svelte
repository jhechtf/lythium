<script lang="ts" module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import ReviewWorkspace from './reviewWorkspace.svelte';

  const file = (filename: string, changes = 2) => ({
    filename,
    status: 'modified' as const,
    additions: changes - 1,
    deletions: 1,
    changes,
    patch: '@@ -1,2 +1,2 @@\n const a = 1;\n-old();\n+updated();',
  });

  const files = [file('src/api/admin.ts'), file('package.json')];

  const { Story } = defineMeta({
    component: ReviewWorkspace,
    args: { files },
    tags: ['autodocs'],
  });
</script>

<Story name="Default" />

<!-- Files over the large-diff limit start collapsed. -->
<Story
  name="Large file"
  args={{ files: [...files, file('src/generated.ts', 5000)] }}
/>

<!-- A folder whose only child is a folder shares its row in the tree. -->
<Story
  name="Compacted folders"
  args={{
    files: [
      file('src/lib/components/componentA/componentA.svelte'),
      file('src/lib/server/something-for-componentA.remote.ts'),
      file('package.json'),
    ],
  }}
/>

<Story name="No files" args={{ files: [] }} />
