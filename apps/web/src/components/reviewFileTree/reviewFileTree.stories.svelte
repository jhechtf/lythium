<script lang="ts" module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { buildFileTree } from '#lib/review/fileTree.ts';
  import ReviewFileTree from './reviewFileTree.svelte';

  const nodes = buildFileTree(
    [
      'src/api/routes/admin.ts',
      'src/api/middleware/auth.ts',
      'src/config/permissions.yaml',
      'package.json',
    ].map((filename) => ({
      filename,
      status: 'modified' as const,
      additions: 1,
      deletions: 1,
      changes: 2,
    })),
  );

  const { Story } = defineMeta({
    component: ReviewFileTree,
    args: { nodes, selected: 'src/api/routes/admin.ts' },
    tags: ['autodocs'],
  });
</script>

<Story name="Default" />
