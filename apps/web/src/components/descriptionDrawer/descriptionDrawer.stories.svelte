<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import DescriptionDrawer from './descriptionDrawer.svelte';

const { Story } = defineMeta({
  component: DescriptionDrawer,
  args: {
    open: true,
    title: 'PR #482 - Refactor auth middleware',
    html: '<p>Refactors the authentication middleware.</p><h2>Why</h2><p>Each admin route checks <code>req.user.isAdmin</code> on its own.</p><h2>Changes</h2><ul><li><strong>Middleware</strong>: adds <code>requirePermission()</code>.</li><li><strong>Permissions</strong>: maps each role to named permissions.</li></ul>',
  },
});
</script>

<Story name="Open" />
