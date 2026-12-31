<script lang="ts" module>
import { defineMeta } from '@storybook/addon-svelte-csf';
import Markdown from './markdown.svelte';

const { Story } = defineMeta({
  component: Markdown,
  args: {
    html: '<h1>Heading 1</h1><p>Text with <strong>bold</strong>, <code>code</code> and <a href="https://github.com">a link</a>.</p><h2>Heading 2</h2><ul><li>One<ul><li>Nested</li></ul></li><li>Two</li></ul><ol><li>First</li><li>Second</li></ol><blockquote><p>A quote</p></blockquote><pre><code>const x = 1;</code></pre><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
  },
  tags: ['autodocs'],
});
</script>

<Story name="Default" />
