<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import CommentBody from './commentBody.svelte';
import { suggestionHtml } from './testing.ts';

const { Story } = defineMeta({
  component: CommentBody,
  args: { filename: 'src/limits.ts' },
  tags: ['autodocs'],
});
</script>

<Story
  name="Formatted"
  args={{
    html: '<p dir="auto">Use <code>limit</code>, <strong>not</strong> <a href="https://github.com">this</a>:</p><div class="highlight highlight-source-ts" dir="auto"><pre>const limit = 10;\nexport default limit;</pre></div><blockquote><p>A quote</p></blockquote>',
  }}
/>

<Story
  name="Suggested change"
  args={{
    html: `<p>Name it:</p>${suggestionHtml(['const a = 10;', 'run(a);'], ['const limit = 10;', 'run(limit);'])}`,
  }}
/>

<Story
  name="Suggested deletion"
  args={{ html: suggestionHtml(['console.log(limit);'], []) }}
/>
