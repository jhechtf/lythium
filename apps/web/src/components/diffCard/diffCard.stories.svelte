<script lang="ts" module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import DiffCard from './diffCard.svelte';

  const file = {
    filename: 'src/api/routes/admin.ts',
    status: 'modified' as const,
    additions: 2,
    deletions: 1,
    changes: 3,
    patch: [
      '@@ -18,3 +18,4 @@ export function adminRoutes(router: Router) {',
      "   router.get('/metrics', async (req, res) => {",
      '-  if (!req.user || !req.user.isAdmin) {',
      '+  const allowed = requirePermission(req, Permission.VIEW_METRICS);',
      '+  if (!allowed) {',
      '     return res.status(403).end();',
    ].join('\n'),
  };

  const { Story } = defineMeta({
    component: DiffCard,
    args: { file },
    tags: ['autodocs'],
  });
</script>

<Story name="Open" />

<Story name="Collapsed" args={{ file, open: false }} />

<!-- GitHub sends no patch for binary files. -->
<Story
  name="Binary"
  args={{
    file: {
      filename: 'static/logo.png',
      status: 'added',
      additions: 0,
      deletions: 0,
      changes: 0,
    },
  }}
/>
