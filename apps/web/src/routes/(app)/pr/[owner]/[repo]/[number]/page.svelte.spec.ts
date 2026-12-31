import type { PRDetailsResponse, StackItem } from '@lythium/api/types';
import type { ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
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

const props = (
  number: number,
  stack: StackItem[],
  progress: Progress = null,
  extra: {
    submittedStack?: number[] | null;
    details?: PRDetailsResponse | null;
  } = {},
) =>
  ({
    data: {
      owner: 'acme',
      repo: 'web',
      number,
      stack,
      submittedStack: extra.submittedStack ?? null,
      viewer: null,
      details: Promise.resolve(extra.details ?? null),
      checks: Promise.resolve(null),
      progress,
    },
  }) as unknown as ComponentProps<typeof Page>;

const stack = [stackItem(7, 'parent.ts'), stackItem(8, 'child.ts')];

/**
 * The page's guided-review endpoints; `groups` decides which view shows.
 * Saving a Viewed mark answers `viewedStatus`.
 */
function stubGuided(
  groups: unknown[] = [],
  viewedStatus = 204,
  canEdit = false,
) {
  const fetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/viewed')) {
      return new Response(null, { status: viewedStatus });
    }
    if (url.endsWith('/groups')) {
      return Response.json({
        headSha: 'abc',
        groups,
        unassigned: [],
        totalFiles: 1,
        canEdit,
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

  it('steps through the stack ly submit linked, bottom to top, keeping it', async () => {
    // The diff API only knows PRs below this one; the link knows all three.
    await render(Page, props(8, stack, null, { submittedStack: [7, 8, 9] }));
    const nav = page.getByRole('navigation', { name: 'Submitted stack' });
    await expect
      .element(nav.getByText('PR 2 of 3 in this stack'))
      .toBeVisible();
    for (const n of [7, 8, 9]) {
      await expect
        .element(nav.getByRole('link', { name: `#${n}`, exact: true }))
        .toHaveAttribute('href', `/pr/acme/web/${n}?stack=7,8,9`);
    }
    await expect
      .element(nav.getByRole('link', { name: '#8', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(nav.getByRole('link', { name: '← Previous' }))
      .toHaveAttribute('href', '/pr/acme/web/7?stack=7,8,9');
    await expect
      .element(nav.getByRole('link', { name: 'Next →' }))
      .toHaveAttribute('href', '/pr/acme/web/9?stack=7,8,9');
  });

  it('ends the stack at the top PR', async () => {
    await render(
      Page,
      props(9, [...stack, stackItem(9, 'top.ts')], null, {
        submittedStack: [7, 8, 9],
      }),
    );
    const nav = page.getByRole('navigation', { name: 'Submitted stack' });
    await expect
      .element(nav.getByText('PR 3 of 3 in this stack'))
      .toBeVisible();
    expect(nav.element().textContent).not.toContain('Next');
  });

  it('invites a PR made outside ly to get a walkthrough, for its author', async () => {
    stubGuided([], 204, true);
    await render(Page, props(8, stack));
    await expect
      .element(
        page.getByRole('heading', {
          name: 'Would you like to create a guided walkthrough for this PR?',
        }),
      )
      .toBeVisible();
    await expect
      .poll(() => document.getElementById('file-child.ts'))
      .not.toBeNull();
  });

  it('explains to a read-only reviewer who to ask', async () => {
    stubGuided([], 204, false);
    await render(Page, props(8, stack));
    const note = page.getByRole('region', { name: 'No guided walkthrough' });
    await expect.element(note).toBeVisible();
    expect(note.element().textContent?.replace(/\s+/g, ' ')).toContain(
      'someone with write access to this repository',
    );
    expect(
      document.querySelector('[aria-labelledby="invite-title"]'),
    ).toBeNull();
  });

  describe('PR description', () => {
    const details: PRDetailsResponse = {
      number: 8,
      title: 'Change 8',
      body: null,
      state: 'open',
      author: 'octocat',
      head: ref('feat/8'),
      base: ref('main'),
      labels: [],
      reviewers: [],
      stats: { files_changed: 1, additions: 12, deletions: 4 },
      latest_commit: null,
      parent_pr: null,
      merge: { mergeable: true, blocked_by: [] },
      body_html: '<h2>Summary</h2><p>Moves the check into one place.</p>',
      html_url: 'https://github.com/acme/web/pull/8',
    };
    const row = () => page.getByRole('button', { name: /Read more/ });
    const drawer = () => page.getByRole('dialog', { name: 'PR description' });

    it('opens the full description from the preview row and gives focus back', async () => {
      await render(Page, props(8, stack, null, { details }));
      await expect
        .element(row().getByText('Moves the check into one place.'))
        .toBeVisible();
      (row().element() as HTMLElement).focus();
      await userEvent.keyboard('{Enter}');
      await expect.element(drawer()).toBeVisible();
      await expect
        .element(drawer().getByRole('heading', { name: 'Summary' }))
        .toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.element(row()).toHaveFocus();
    });

    it('says so when there is none', async () => {
      await render(
        Page,
        props(8, stack, null, { details: { ...details, body_html: null } }),
      );
      await expect
        .element(page.getByText('No description provided.'))
        .toBeVisible();
    });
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
    const box = () => page.getByRole('checkbox', { name: 'Viewed: child.ts' });

    it('starts files viewed at the displayed head collapsed and saves changes', async () => {
      const fetch = stubGuided();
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

    it('keeps marks in the all-files view of a grouped PR', async () => {
      stubGuided([
        {
          id: 1,
          name: 'Child change',
          description: null,
          position: 0,
          source: 'manual',
          createdBy: null,
          files: [{ path: 'child.ts', startLine: null, endLine: null }],
        },
      ]);
      await render(
        Page,
        props(8, stack, { headSha: 'abc', viewedPaths: ['child.ts'] }),
      );
      await page.getByRole('button', { name: 'Show all files' }).click();
      await expect.element(box()).toBeChecked();
    });

    it('reports a refused save instead of keeping the mark', async () => {
      stubGuided([], 502);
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

  it('reads unchanged files at the shown head only when asked, without writes', async () => {
    // The file sidebar is hidden on phone-sized screens.
    await page.viewport(1280, 800);
    const guided = stubGuided();
    const sha = 'd'.repeat(40);
    const shown = stackItem(8, 'child.ts');
    shown.pr.head = { ...shown.pr.head, sha };
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).startsWith('/pr/acme/web/8/context/tree')) {
          return Response.json({
            headSha: sha,
            path: '',
            entries: [
              { name: 'child.ts', path: 'child.ts', type: 'file', size: 3 },
              { name: 'README.md', path: 'README.md', type: 'file', size: 3 },
            ],
            truncated: false,
          });
        }
        return guided(input, init);
      },
    );
    vi.stubGlobal('fetch', fetch);
    await render(
      Page,
      props(8, [stack[0], shown], { headSha: sha, viewedPaths: [] }),
    );
    await expect
      .element(page.getByRole('button', { name: 'Browse repository root' }))
      .toBeVisible();
    const contextCalls = () =>
      fetch.mock.calls.filter(([u]) => String(u).includes('/context/'));
    expect(contextCalls()).toHaveLength(0);

    await page.getByRole('button', { name: 'Browse repository root' }).click();
    await expect
      .element(page.getByRole('button', { name: 'README.md' }))
      .toBeVisible();
    expect(contextCalls().map(([u]) => String(u))).toEqual([
      `/pr/acme/web/8/context/tree?sha=${sha}&path=`,
    ]);
    await expect
      .element(page.getByRole('button', { name: 'child.ts Changed' }))
      .toBeVisible();
    // Context files don't count as changed.
    expect(document.querySelector('.stats')?.textContent).toMatch(
      /^\s*1\s+file\s+changed/,
    );
    expect(
      fetch.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET'),
    ).toBe(true);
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
