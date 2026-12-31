<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import DescriptionPreview from './descriptionPreview.svelte';

const image =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='90'%3E%3Crect width='160' height='90' fill='%23cbd5e1'/%3E%3C/svg%3E";
const preview =
  'Refactors the authentication middleware and updates authorization checks for administrative and user-data endpoints.';

const { Story } = defineMeta({
  component: DescriptionPreview,
  args: {
    description: { html: `<p>${preview}</p>`, preview, images: [] },
    onopen: () => {},
  },
  tags: ['autodocs'],
});
</script>

<Story name="Text only" />
<Story
  name="With images"
  args={{
    description: { html: '', preview, images: [image, image, image] },
  }}
/>
<Story name="Loading" args={{ description: null, state: 'loading' }} />
<Story name="No description" args={{ description: null }} />
<Story name="Failed" args={{ description: null, state: 'failed' }} />
