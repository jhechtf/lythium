import type {
  PRDetailsResponse,
  StackItem,
  StackSummaryResponse,
} from '@lythium/api/types';
import type { ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../../../../../app.css';
import { stackSummary } from '#components/stackSection/stackSection.testdata.ts';
import Page from './+page.svelte';
import PageFixture from './page.fixture.svelte';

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

/** A PR whose files are each much taller than the window. */
const longItem = (number: number, paths: string[]): StackItem => {
  const item = stackItem(number, paths[0]);
  const patch = `@@ -0,0 +1,150 @@\n${'+const a = 1;\n'.repeat(150).trimEnd()}`;
  item.diff.files = paths.map((filename) => ({
    ...item.diff.files[0],
    filename,
    patch,
  }));
  return item;
};

type Progress = { headSha: string; viewedPaths: string[] } | null;

const props = (
  number: number,
  stack: StackItem[],
  progress: Progress = null,
  extra: {
    submittedStack?: number[] | null;
    details?: PRDetailsResponse | null;
    stackSummary?: StackSummaryResponse | null;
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
      stackSummary: Promise.resolve(extra.stackSummary ?? null),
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

  it('links the PRs above the bottom one without a submitted stack', async () => {
    await page.viewport(1280, 800);
    await render(
      Page,
      props(7, [stack[0]], null, { stackSummary: stackSummary([7, 8, 9], 7) }),
    );
    const nav = page.getByRole('navigation', {
      name: 'Pull requests in this stack',
    });
    for (const n of [8, 9]) {
      await expect
        .element(nav.getByRole('link', { name: new RegExp(`^#${n} `) }))
        .toHaveAttribute('href', `/pr/acme/web/${n}`);
    }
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

    it('offers a Description button only once the row has scrolled away', async () => {
      await page.viewport(1280, 800);
      await render(
        Page,
        props(8, [longItem(8, ['a.ts', 'b.ts'])], null, { details }),
      );
      const button = () =>
        page.getByRole('button', { name: 'Description', exact: true });
      await expect.element(row()).toBeVisible();
      await expect.element(button()).not.toBeInTheDocument();
      // Too short to scroll until the diffs are there.
      await expect
        .poll(() => document.documentElement.scrollHeight)
        .toBeGreaterThan(3000);

      window.scrollTo(0, 1500);
      await expect.element(button()).toBeVisible();
      await button().click();
      await expect.element(drawer()).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.element(button()).toHaveFocus();
      expect(window.scrollY).toBe(1500);

      window.scrollTo(0, 0);
      await expect.element(button()).not.toBeInTheDocument();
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

  it('opens the command palette on the Windows shortcut, and stops handling it once left', async () => {
    const palette = () =>
      document.querySelector(
        'dialog[aria-label="Command palette"]',
      ) as HTMLDialogElement | null;
    // Whether anything prevented a Ctrl+K keydown's default.
    const ctrlKPrevented = () => {
      const event = new KeyboardEvent('keydown', {
        key: 'k',
        code: 'KeyK',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const { unmount } = await render(PageFixture, {
      platform: 'windows',
      ...props(8, stack),
    });
    expect(palette()?.open).toBe(false);
    await userEvent.keyboard('{Control>}k{/Control}');
    await expect.poll(() => palette()?.open).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => palette()?.open).toBe(false);
    expect(ctrlKPrevented()).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => palette()?.open).toBe(false);

    await unmount();
    expect(palette()).toBeNull();
    expect(ctrlKPrevented()).toBe(false);
    expect(palette()).toBeNull();
  });

  describe('Search & jump button', () => {
    const palette = () =>
      document.querySelector(
        'dialog[aria-label="Command palette"]',
      ) as HTMLDialogElement;
    const button = () =>
      page.getByRole('button', { name: 'Search & jump', exact: true });

    it.each([
      { platform: 'mac', hint: '⌘K', aria: 'Meta+K', open: '{Meta>}k{/Meta}' },
      {
        platform: 'windows',
        hint: 'Ctrl+K',
        aria: 'Control+K',
        open: '{Control>}k{/Control}',
      },
    ] as const)(
      'opens the palette from the top bar with the $platform hint',
      async ({ platform, hint, aria, open }) => {
        await render(PageFixture, { platform, ...props(8, stack) });
        await expect
          .element(button())
          .toHaveTextContent(`Search & jump ${hint}`);
        await expect
          .element(button())
          .toHaveAttribute('aria-haspopup', 'dialog');
        await expect
          .element(button())
          .toHaveAttribute('aria-keyshortcuts', aria);
        // Just before Finish Review, in the title row.
        const finish = page
          .getByRole('button', { name: 'Finish Review' })
          .element();
        expect(button().element().nextElementSibling?.contains(finish)).toBe(
          true,
        );
        expect(button().element().closest('.top-bar')).not.toBeNull();

        await button().click();
        await expect.poll(() => palette().open).toBe(true);
        await expect
          .element(page.getByRole('combobox', { name: 'Search' }))
          .toHaveFocus();
        await userEvent.keyboard('{Escape}');
        await expect.poll(() => palette().open).toBe(false);
        await expect.element(button()).toHaveFocus();

        // The shortcut still opens it too.
        await userEvent.keyboard(open);
        await expect.poll(() => palette().open).toBe(true);
        await userEvent.keyboard('{Escape}');
        await expect.poll(() => palette().open).toBe(false);
      },
    );

    it('gives focus back even when the click left it elsewhere', async () => {
      await render(PageFixture, { platform: 'windows', ...props(8, stack) });
      const el = button().element() as HTMLButtonElement;
      (document.activeElement as HTMLElement | null)?.blur();
      // As in browsers that don't focus a clicked button.
      el.click();
      expect(document.activeElement).not.toBe(el);
      await expect.poll(() => palette().open).toBe(true);
      await userEvent.keyboard('{Escape}');
      await expect.poll(() => palette().open).toBe(false);
      await expect.element(button()).toHaveFocus();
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

  describe('sticky headers', () => {
    const paths = ['a.ts', 'b.ts', 'c.ts'];
    const box = (selector: string) =>
      (document.querySelector(selector) as HTMLElement).getBoundingClientRect();
    const summary = (path: string) => `[id="file-${path}"] summary`;

    beforeEach(async () => {
      await page.viewport(1280, 800);
      await render(
        Page,
        props(8, [longItem(8, paths)], { headSha: 'abc', viewedPaths: [] }),
      );
      await expect
        .poll(() => document.getElementById('file-c.ts'))
        .not.toBeNull();
    });
    afterEach(() => window.scrollTo(0, 0));

    it('stacks the title row, review bar and file header without overlap', async () => {
      window.scrollTo(0, 1200);
      await expect.poll(() => box('.head').top).toBe(0);
      expect(box('.toolbar').top).toBeCloseTo(box('.head').bottom, 0);
      expect(box(summary('a.ts')).top).toBeCloseTo(box('.toolbar').bottom, 0);
      await expect
        .poll(() => document.querySelector('.toolbar')?.classList)
        .toContain('stuck');
    });

    it('leaves no gap when the bars have fractional heights', async () => {
      const head = document.querySelector('.head') as HTMLElement;
      const bar = document.querySelector('.toolbar') as HTMLElement;
      head.style.height = '120.4px';
      bar.style.height = '69.4px';
      window.scrollTo(0, 1200);
      await expect
        .poll(() => Math.abs(box('.toolbar').top - box('.head').bottom))
        .toBeLessThan(0.1);
      await expect
        .poll(() => Math.abs(box(summary('a.ts')).top - box('.toolbar').bottom))
        .toBeLessThan(0.1);
    });

    it('lands below the sticky bars when jumping to a file', async () => {
      await page.getByRole('button', { name: 'b.ts', exact: true }).click();
      await expect
        .poll(() =>
          Math.round(box(summary('b.ts')).top - box('.toolbar').bottom),
        )
        .toBeGreaterThanOrEqual(0);
      expect(box(summary('b.ts')).top - box('.toolbar').bottom).toBeLessThan(
        20,
      );
    });

    it('stays at a file marked as viewed partway through it', async () => {
      window.scrollTo(0, 1200);
      await expect
        .poll(() =>
          Math.round(box(summary('a.ts')).top - box('.toolbar').bottom),
        )
        .toBe(0);
      const before = box(summary('a.ts')).top;
      await page.getByRole('checkbox', { name: 'Viewed: a.ts' }).click();
      const card = document.getElementById('file-a.ts') as HTMLDetailsElement;
      await expect.poll(() => card.open).toBe(false);
      await new Promise((r) => setTimeout(r, 100));
      // Scrolling snaps to whole pixels; the sticky position may not be one.
      expect(Math.abs(box(summary('a.ts')).top - before)).toBeLessThan(1);
      await expect.element(page.getByText('1 of 3 viewed')).toBeVisible();
    });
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

describe('pending comments on the review page', () => {
  it('counts Finish Review down to none when the last pending comment is deleted', async () => {
    const pending = {
      id: 'PRRT_1',
      path: 'child.ts',
      side: 'RIGHT',
      line: 1,
      startSide: null,
      startLine: null,
      originalLine: 1,
      originalStartLine: null,
      subjectType: 'LINE',
      isOutdated: false,
      isResolved: false,
      viewerCanReply: true,
      diffHunk: null,
      pending: true,
      comments: [
        {
          id: 'PRRC_1',
          author: { login: 'me', id: 2, avatarUrl: null },
          body: 'Only pending comment',
          createdAt: '2026-01-02T03:04:05Z',
          updatedAt: '2026-01-02T03:04:05Z',
          lastEditedAt: null,
          pending: true,
          reviewId: 'PRR_1',
          replyToId: null,
          htmlUrl: null,
          viewerDidAuthor: true,
          viewerCanUpdate: true,
          viewerCanDelete: true,
        },
      ],
    };
    const guided = stubGuided();
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/guided/comments')) {
          return Response.json({
            headSha: 'abc',
            files: [{ path: 'child.ts', threads: [pending] }],
            pendingReview: { id: 'PRR_1', commitId: 'abc', commentCount: 1 },
            truncated: false,
          });
        }
        if (
          url.endsWith('/guided/comments/PRRC_1') &&
          init?.method === 'DELETE'
        ) {
          return new Response(null, { status: 204 });
        }
        return guided(input, init);
      },
    );
    vi.stubGlobal('fetch', fetch);
    await render(Page, props(8, stack));
    const finish = page.getByRole('button', { name: 'Finish Review' });
    await finish.click();
    await expect
      .element(
        page.getByText('Your 1 pending comment will be published with it.'),
      )
      .toBeVisible();
    await userEvent.keyboard('{Escape}');

    await page
      .getByRole('button', { name: 'Delete pending comment' })
      .click({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Delete comment' }).click();
    await expect
      .element(page.getByText('Only pending comment'))
      .not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      '/pr/acme/web/8/guided/comments/PRRC_1',
      {
        method: 'DELETE',
        headers: undefined,
        body: undefined,
      },
    );
    await finish.click();
    await expect
      .element(page.getByText('You have no pending comments.'))
      .toBeVisible();
  });
});
