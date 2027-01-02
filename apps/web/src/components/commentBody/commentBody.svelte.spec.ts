import type { ReviewComment, ReviewThread } from '@lythium/api/types';
import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import ReviewThreadView from '#components/reviewThread/reviewThread.svelte';
import { token } from '#lib/testing/token.ts';
import CommentBody from './commentBody.svelte';
import { suggestionHtml } from './testing.ts';

const show = async (html: string, filename = 'src/a.ts') => {
  const { container } = await render(CommentBody, {
    html,
    filename,
    url: 'https://github.com/o/r/pull/7#discussion_r1',
  });
  return container;
};

/** Each line of the nth code block as its marker and text. */
const lines = (root: Element, block = 0) =>
  [...root.querySelectorAll('pre.code')[block].querySelectorAll('.line')].map(
    (line) =>
      `${line.matches('.removed') ? '-' : line.matches('.added') ? '+' : ' '}${line.textContent.replace(/\n$/, '')}`,
  );

const colored = (root: Element) =>
  expect.poll(() => root.querySelectorAll('.line span[style]').length);

afterEach(() => {
  document.documentElement.style.colorScheme = '';
});

describe('CommentBody', () => {
  it('shows a multi-line suggestion as a labelled diff', async () => {
    const root = await show(
      suggestionHtml(['const a = 1;', '', 'run(a < 2);'], ['run(1);']),
    );
    await expect
      .element(page.getByRole('group', { name: 'Suggested change' }))
      .toBeVisible();
    expect(lines(root)).toEqual([
      '-const a = 1;',
      '-',
      '-run(a < 2);',
      '+run(1);',
    ]);
    await colored(root).toBeGreaterThan(0);
    // Coloring changes nothing about the text, and empty lines keep their height.
    expect(lines(root)).toEqual([
      '-const a = 1;',
      '-',
      '-run(a < 2);',
      '+run(1);',
    ]);
    const [first, empty] = root.querySelectorAll<HTMLElement>('.line');
    expect(empty.offsetHeight).toBe(first.offsetHeight);
  });

  it('shows several suggestions, and one that deletes the line', async () => {
    const root = await show(
      `${suggestionHtml(['a'], ['b'])}<p>or</p>${suggestionHtml(['a'], [])}`,
    );
    expect(lines(root, 0)).toEqual(['-a', '+b']);
    expect(lines(root, 1)).toEqual(['-a']);
  });

  it('highlights a code block in its own language', async () => {
    const root = await show(
      '<div class="highlight highlight-source-json-comments" dir="auto"><pre class="notranslate">{ <span class="pl-c">// why</span>\n  "a": 1 }</pre></div>',
      'notes.unknown',
    );
    expect(lines(root)).toEqual([' { // why', '   "a": 1 }']);
    await colored(root).toBeGreaterThan(1);
  });

  it('leaves a suggestion GitHub could not place as a code block', async () => {
    const root = await show(
      '<pre lang="suggestion"><code>const b = 2;</code></pre>',
    );
    expect(root.querySelector('.suggestion')).toBeNull();
    expect(root.querySelector('pre')?.textContent).toBe('const b = 2;');
  });

  it('shows the swatch after a color code as a dot', async () => {
    const root = await show(
      '<p><code>#b91c1c<span class="ml-1 d-inline-block border circle color-border-subtle" style="background-color: #b91c1c; height: 8px; width: 8px;"></span></code></p>',
    );
    const swatch = root.querySelector('.circle') as HTMLElement;
    expect(swatch.offsetWidth).toBeGreaterThanOrEqual(8);
    expect(swatch.offsetWidth).toBe(swatch.offsetHeight);
  });

  it('opens links in a new tab, relative to GitHub', async () => {
    await show('<p><a href="/o/r/issues/1">an issue</a></p>');
    const link = page.getByRole('link', { name: 'an issue' });
    await expect
      .element(link)
      .toHaveAttribute('href', 'https://github.com/o/r/issues/1');
    await expect.element(link).toHaveAttribute('target', '_blank');
  });

  it.each(['light', 'dark'] as const)(
    'uses the %s theme for added lines',
    async (scheme) => {
      document.documentElement.style.colorScheme = scheme;
      const root = await show(suggestionHtml(['a'], ['b']));
      const added = root.querySelector('.line.added') as HTMLElement;
      expect(getComputedStyle(added).backgroundColor).toBe(
        token(scheme, '--color-added-line-token'),
      );
    },
  );
});

describe('a review thread', () => {
  const comment = (over: Partial<ReviewComment>): ReviewComment => ({
    id: 'C1',
    author: { login: 'octocat', id: 1, avatarUrl: null },
    body: '**Bold**',
    bodyHtml: '<p><strong>Bold</strong></p>',
    createdAt: '2026-01-02T03:04:05Z',
    updatedAt: '2026-01-02T03:04:05Z',
    lastEditedAt: null,
    pending: false,
    reviewId: 'R1',
    replyToId: null,
    htmlUrl: null,
    viewerDidAuthor: false,
    viewerCanUpdate: false,
    viewerCanDelete: false,
    ...over,
  });
  const thread = (comments: ReviewComment[]): ReviewThread => ({
    id: 'T1',
    path: 'src/a.ts',
    side: 'RIGHT',
    line: 2,
    startSide: null,
    startLine: null,
    originalLine: 2,
    originalStartLine: null,
    subjectType: 'LINE',
    isOutdated: false,
    isResolved: false,
    viewerCanReply: false,
    diffHunk: null,
    pending: false,
    comments,
  });

  it('renders comments and replies, and source without HTML as text', async () => {
    const source = '<img src=x onerror=alert(1)>';
    const { container } = await render(ReviewThreadView, {
      thread: thread([
        comment({}),
        comment({ id: 'C2', bodyHtml: '<p><em>Reply</em></p>' }),
        comment({ id: 'C3', body: source, bodyHtml: '' }),
      ]),
    });
    expect(container.querySelector('strong')?.textContent).toBe('Bold');
    expect(container.querySelector('em')?.textContent).toBe('Reply');
    await expect.element(page.getByText(source)).toBeVisible();
    expect(container.querySelector('img')).toBeNull();
  });

  it('scrolls long code inside the comment', async () => {
    const { container } = await render(ReviewThreadView, {
      thread: thread([
        comment({ bodyHtml: suggestionHtml(['a'], ['x'.repeat(2000)]) }),
      ]),
    });
    container.style.width = '400px';
    const pre = container.querySelector('pre') as HTMLElement;
    expect(pre.scrollWidth).toBeGreaterThan(pre.clientWidth);
    expect(container.scrollWidth).toBe(400);
    // The row's color reaches the end of the longest line.
    const [short, long] = pre.querySelectorAll<HTMLElement>('.line');
    expect(short.offsetWidth).toBe(long.offsetWidth);
  });
});
