import type { StackItem } from '@lythium/api/types';
import type { ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

/** The page's guided-review endpoints; `groups` decides which view shows. */
function stubGuided(groups: unknown[] = []) {
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/groups')) {
      return Response.json({
        headSha: 'abc',
        groups,
        unassigned: [],
        totalFiles: 1,
      });
    }
    if (url.endsWith('/progress')) {
      return Response.json({
        headSha: 'abc',
        groups: { total: groups.length, reviewed: 1, reviewedIds: [1] },
        files: { total: 1, viewed: 0, viewedPaths: [] },
      });
    }
    if (url.endsWith('/comments')) {
      return Response.json({
        headSha: 'abc',
        files: [],
        pendingReview: { id: 'PRR_1', commitId: 'abc', commentCount: 2 },
        truncated: false,
      });
    }
    return Response.json({ error: 'Not found' }, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

beforeEach(() => {
  stubGuided();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('review page', () => {
  it("shows the requested PR's files, not its parent's", async () => {
    await render(Page, props(8, stack));
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('PR #8 - Change 8');
    await expect
      .poll(() => document.getElementById('file-child.ts'))
      .not.toBeNull();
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

  it("loads the PR's groups and shows progress and Finish Review in the top bar", async () => {
    const fetch = stubGuided([
      {
        id: 1,
        name: 'Child change',
        description: null,
        position: 0,
        source: 'manual',
        createdBy: null,
        files: [{ path: 'child.ts', startLine: null, endLine: null }],
      },
      {
        id: 2,
        name: 'Follow-up',
        description: null,
        position: 1,
        source: 'manual',
        createdBy: null,
        files: [],
      },
    ]);
    await render(Page, props(8, stack));
    expect(fetch).toHaveBeenCalledWith(
      '/pr/acme/web/8/guided/groups',
      expect.anything(),
    );
    await expect
      .element(page.getByText('1 of 2 groups reviewed'))
      .toBeVisible();
    await expect
      .element(page.getByRole('heading', { name: 'Follow-up' }))
      .toBeVisible();
    await page.getByRole('button', { name: 'Finish Review' }).click();
    await expect
      .element(
        page.getByText('Your 2 pending comments will be published with it.'),
      )
      .toBeVisible();
  });
});
