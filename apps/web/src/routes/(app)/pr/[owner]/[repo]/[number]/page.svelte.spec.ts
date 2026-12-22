import type { StackItem } from '@lythium/api/types';
import type { ComponentProps } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

type Progress = { headSha: string; viewedPaths: string[] } | null;

const props = (number: number, stack: StackItem[], progress: Progress = null) =>
  ({
    data: {
      owner: 'acme',
      repo: 'web',
      number,
      stack,
      viewer: null,
      details: Promise.resolve(null),
      checks: Promise.resolve(null),
      progress,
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

  describe('Viewed marks', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const box = () => page.getByRole('checkbox', { name: 'Viewed: child.ts' });

    it('starts files viewed at the displayed head collapsed and saves changes', async () => {
      const fetch = vi
        .spyOn(window, 'fetch')
        .mockResolvedValue(new Response(null, { status: 204 }));
      await render(
        Page,
        props(8, stack, { headSha: 'ABC', viewedPaths: ['child.ts'] }),
      );
      await expect.element(box()).toBeChecked();
      const card = document.getElementById(
        'file-child.ts',
      ) as HTMLDetailsElement;
      expect(card.open).toBe(false);

      await box().click();
      await expect.poll(() => card.open).toBe(true);
      expect(fetch).toHaveBeenCalledWith('/pr/acme/web/8/viewed', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: 'child.ts', viewed: false }),
      });
    });

    it('reports a refused save instead of keeping the mark', async () => {
      vi.spyOn(window, 'fetch').mockResolvedValue(
        new Response(null, { status: 502 }),
      );
      await render(Page, props(8, stack, { headSha: 'abc', viewedPaths: [] }));
      await box().click();
      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('Couldn’t save child.ts as viewed. Try again.');
      await expect.element(box()).not.toBeChecked();
    });

    it('ignores marks for another head and turns marking off', async () => {
      await render(
        Page,
        props(8, stack, { headSha: 'def', viewedPaths: ['child.ts'] }),
      );
      await expect
        .element(page.getByText(/changed since the diff loaded/))
        .toBeVisible();
      expect(document.querySelector('input[type="checkbox"]')).toBeNull();
      expect(
        (document.getElementById('file-child.ts') as HTMLDetailsElement).open,
      ).toBe(true);
    });

    it('still shows the diff when progress is unavailable', async () => {
      await render(Page, props(8, stack));
      await expect
        .element(page.getByText('Viewed marks are unavailable right now.'))
        .toBeVisible();
      expect(
        (document.getElementById('file-child.ts') as HTMLDetailsElement).open,
      ).toBe(true);
    });
  });
});
