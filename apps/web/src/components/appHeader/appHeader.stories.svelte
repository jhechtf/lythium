<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import AppHeader from './appHeader.svelte';

const { Story } = defineMeta({
	component: AppHeader,
	tags: ['autodocs'],
});
</script>

<Story
  name="Signed in"
  args={{
    viewer: {
      name: 'The Octocat',
      login: 'octocat',
      avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
    },
  }}
/>
<Story name="No avatar" args={{ viewer: { name: 'octocat', login: 'octocat', avatarUrl: null } }} />
<Story name="Account unavailable" args={{ viewer: null }} />
