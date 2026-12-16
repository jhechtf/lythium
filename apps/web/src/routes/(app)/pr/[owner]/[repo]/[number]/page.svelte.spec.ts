import type { StackItem } from '@lythium/api/types';
import type { ComponentProps } from 'svelte';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

const ref = (name: string) => ({ ref: name, sha: 'abc', label: name });

const stackItem = (number: number, filename: string): StackItem => ({
  pr: {
    number,
    title: `Change ${number}`,
    html_url: `https://github.com/acme/web/pull/${number}`,
    head: ref(`feat/${number}`),
    base: ref('main'),
  },
  diff: {
    stats: { ahead_by: 1, behind_by: 0, total_commits: 1 },
    files: [
      {
        filename,
        status: 'modified',
        additions: 12,
        deletions: 4,
        changes: 16,
        patch: '@@ -1 +1 @@\n-a\n+b',
      },
    ],
  },
});

const props = (number: number, stack: StackItem[]) =>
  ({
    data: {
      owner: 'acme',
      repo: 'web',
      number,
      stack,
      viewer: null,
      details: Promise.resolve(null),
      checks: Promise.resolve(null),
    },
  }) as unknown as ComponentProps<typeof Page>;

const stack = [stackItem(7, 'parent.ts'), stackItem(8, 'child.ts')];

describe('review page', () => {
  it("shows the requested PR's files, not its parent's", async () => {
    await render(Page, props(8, stack));
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('PR #8 - Change 8');
    expect(document.getElementById('file-child.ts')).not.toBeNull();
    expect(document.getElementById('file-parent.ts')).toBeNull();
  });

  it('links to the other PRs in the stack', async () => {
    await render(Page, props(8, stack));
    const nav = page.getByRole('navigation', { name: 'Stack' });
    await expect
      .element(nav.getByRole('link', { name: /#7/ }))
      .toHaveAttribute('href', '/pr/acme/web/7');
    await expect
      .element(nav.getByRole('link', { name: /#8/ }))
      .toHaveAttribute('aria-current', 'page');
  });

  it('leaves out the stack for a standalone PR', async () => {
    await render(Page, props(7, [stack[0]]));
    await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(document.querySelector('nav[aria-label="Stack"]')).toBeNull();
  });

  it('resets the filter when moving to another PR', async () => {
    const { rerender } = await render(Page, props(8, stack));
    await page.getByPlaceholder('Filter files...').fill('child');
    await rerender(props(7, [stack[0]]));
    await expect
      .element(page.getByPlaceholder('Filter files...'))
      .toHaveValue('');
    expect(document.getElementById('file-parent.ts')).not.toBeNull();
  });
});
