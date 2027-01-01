import type { DiffFile, ReviewThread } from '@lythium/api/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import { parsePatch } from '#lib/review/patch.ts';
import GroupFileCard, { LARGE_DIFF_LINES } from './groupFileCard.svelte';

vi.mock('#lib/review/patch.ts', { spy: true });

const file: DiffFile = {
  filename: 'src/a.ts',
  status: 'modified',
  additions: 1,
  deletions: 1,
  changes: 2,
  patch: '@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three',
};

const entry = {
  key: 'a',
  path: 'src/a.ts',
  file,
  startLine: null,
  endLine: null,
};

const thread = (over: Partial<ReviewThread>): ReviewThread => ({
  id: 'PRRT_1',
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
  viewerCanReply: true,
  diffHunk: null,
  pending: false,
  comments: [
    {
      id: `C_${over.id ?? '1'}`,
      author: { login: 'octocat', id: 1, avatarUrl: null },
      body: `Comment on ${over.id ?? 'PRRT_1'}`,
      createdAt: '2026-01-02T03:04:05Z',
      updatedAt: '2026-01-02T03:04:05Z',
      lastEditedAt: null,
      pending: over.pending ?? false,
      reviewId: null,
      replyToId: null,
      htmlUrl: null,
      viewerDidAuthor: false,
      viewerCanUpdate: false,
      viewerCanDelete: false,
    },
  ],
  ...over,
});

/** The row (or thread) right before `el` in the diff. */
const previousRow = (el: Element | null) =>
  el
    ?.closest('.inline')
    ?.previousElementSibling?.textContent?.replace(/\s+/g, ' ')
    .trim();

/** A file with two hunks: lines 2 and 21 of the new file change. */
const twoHunks: DiffFile = {
  filename: 'src/b.ts',
  status: 'modified',
  additions: 3,
  deletions: 2,
  changes: 5,
  patch: [
    '@@ -1,3 +1,3 @@',
    ' one',
    '-two',
    '+TWO',
    ' three',
    '@@ -20,3 +20,4 @@',
    ' twenty',
    '-old',
    '+new',
    '+newer',
    ' end',
  ].join('\n'),
};

const header = () =>
  document.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim();

describe('GroupFileCard', () => {
  beforeEach(() => {
    vi.mocked(parsePatch).mockClear();
  });

  it('counts only the lines in its range, parsing the patch once', async () => {
    await render(GroupFileCard, {
      entry: {
        key: 'b',
        path: 'src/b.ts',
        file: twoHunks,
        startLine: 20,
        endLine: 23,
      },
    });
    await expect.element(page.getByText('newer')).toBeVisible();
    expect(header()).toMatch(/\+2\b.*−1\b/);
    expect(document.body.textContent).not.toContain('TWO');
    expect(parsePatch).toHaveBeenCalledTimes(1);
  });

  it('keeps range totals in the header of a collapsed card', async () => {
    const big = { ...twoHunks, changes: LARGE_DIFF_LINES + 1 };
    await render(GroupFileCard, {
      entry: {
        key: 'b',
        path: 'src/b.ts',
        file: big,
        startLine: 1,
        endLine: 3,
      },
    });
    await expect.element(page.getByText('src/b.ts')).toBeVisible();
    expect(document.querySelector('details')?.open).toBe(false);
    expect(header()).toMatch(/\+1\b.*−1\b/);
    expect(document.querySelector('.lines')).toBeNull();
  });

  it("uses the file's own counts and skips parsing for a collapsed whole file", async () => {
    const big = { ...twoHunks, changes: LARGE_DIFF_LINES + 1 };
    await render(GroupFileCard, {
      entry: {
        key: 'b',
        path: 'src/b.ts',
        file: big,
        startLine: null,
        endLine: null,
      },
    });
    await expect.element(page.getByText('src/b.ts')).toBeVisible();
    expect(header()).toMatch(/\+3\b.*−2\b/);
    expect(parsePatch).not.toHaveBeenCalled();
  });

  it('shows zero totals for a range of a file missing from the diff', async () => {
    await render(GroupFileCard, {
      entry: {
        key: 'c',
        path: 'src/c.ts',
        file: null,
        startLine: 1,
        endLine: 5,
      },
    });
    await expect
      .element(
        page.getByText("This file isn't in the pull request's current diff."),
      )
      .toBeVisible();
    expect(header()).toMatch(/\+0\b.*−0\b/);
  });

  it('puts each thread under the line and side it is on', async () => {
    await render(GroupFileCard, {
      entry,
      threads: [
        thread({ id: 'new', side: 'RIGHT', line: 2 }),
        thread({ id: 'old', side: 'LEFT', line: 2 }),
        thread({ id: 'gone', isOutdated: true, line: null }),
      ],
    });
    const at = (text: string) =>
      [...document.querySelectorAll('.thread')].find((t) =>
        t.textContent?.includes(text),
      ) ?? null;
    expect(previousRow(at('Comment on new'))).toMatch(/^2 \+ TWO/);
    expect(previousRow(at('Comment on old'))).toMatch(/^2 - two/);
    await expect
      .element(page.getByText('Comments on earlier versions of this file'))
      .toBeVisible();
  });

  it('starts a pending thread on the picked line and clears the draft once saved', async () => {
    const oncomment = vi.fn(async () => ({ ok: true as const, data: {} }));
    await render(GroupFileCard, { entry, oncomment });
    await page.getByRole('button', { name: 'Comment on old line 2' }).click();
    const box = page.getByRole('textbox', { name: 'Comment on old line 2' });
    await box.fill('Why remove this?');
    await page.getByRole('button', { name: 'Add comment' }).click();
    expect(oncomment).toHaveBeenCalledWith({
      path: 'src/a.ts',
      line: 2,
      side: 'LEFT',
      body: 'Why remove this?',
    });
    await expect.element(box).not.toBeInTheDocument();
  });

  it('keeps the draft and shows why when a comment is refused', async () => {
    const oncomment = vi.fn(async () => ({
      ok: false as const,
      error: {
        status: 409,
        message: 'The pull request has new commits',
        code: 'stale_head',
      },
    }));
    await render(GroupFileCard, { entry, oncomment });
    await page.getByRole('button', { name: 'Comment on new line 2' }).click();
    const box = page.getByRole('textbox', { name: 'Comment on new line 2' });
    await box.fill('Looks off');
    await page.getByRole('button', { name: 'Add comment' }).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The pull request has new commits');
    await expect.element(box).toHaveValue('Looks off');
  });

  it('offers no comment buttons when commenting is paused', async () => {
    await render(GroupFileCard, { entry });
    await expect.element(page.getByText('TWO')).toBeVisible();
    expect(document.querySelector('.add')).toBeNull();
  });
});

describe('GroupFileCard Viewed checkbox', () => {
  const big = { ...file, changes: LARGE_DIFF_LINES + 1 };
  const details = () => document.querySelector('details') as HTMLDetailsElement;

  it('has no checkbox without a handler', async () => {
    await render(GroupFileCard, { entry });
    await expect.element(page.getByText('TWO')).toBeVisible();
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('names the range, so repeated files are told apart', async () => {
    await render(GroupFileCard, {
      entry: { ...entry, startLine: 1, endLine: 3 },
      onviewedchange: vi.fn(),
    });
    await expect
      .element(
        page.getByRole('checkbox', { name: 'Viewed: src/a.ts lines 1–3' }),
      )
      .not.toBeChecked();
  });

  it('folds when ticked from the keyboard and opens when cleared, a large diff too', async () => {
    const onviewedchange = vi.fn((viewed: boolean) => {
      void screen.rerender({ viewed });
    });
    const screen = await render(GroupFileCard, {
      entry: { ...entry, file: big },
      onviewedchange,
    });
    const box = page.getByRole('checkbox', { name: 'Viewed: src/a.ts' });
    // Large diffs start folded; open it by hand first.
    expect(details().open).toBe(false);
    details().open = true;
    await expect.element(page.getByText('TWO')).toBeVisible();

    (box.element() as HTMLInputElement).focus();
    await userEvent.keyboard(' ');
    expect(onviewedchange).toHaveBeenLastCalledWith(true);
    await expect.element(box).toBeChecked();
    await expect.poll(() => details().open).toBe(false);

    await userEvent.keyboard(' ');
    expect(onviewedchange).toHaveBeenLastCalledWith(false);
    await expect.element(box).not.toBeChecked();
    await expect.poll(() => details().open).toBe(true);
    await expect.element(page.getByText('TWO')).toBeVisible();
  });

  it('starts folded when already viewed, and opening it keeps the mark', async () => {
    await render(GroupFileCard, {
      entry,
      viewed: true,
      onviewedchange: vi.fn(),
    });
    const box = page.getByRole('checkbox', { name: 'Viewed: src/a.ts' });
    await expect.element(box).toBeChecked();
    expect(details().open).toBe(false);
    details().open = true;
    await expect.element(page.getByText('TWO')).toBeVisible();
    await expect.element(box).toBeChecked();
  });
});
