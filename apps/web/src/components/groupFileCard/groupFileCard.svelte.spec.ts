import type { DiffFile, ReviewThread } from '@lythium/api/types';
import { describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import GroupFileCard from './groupFileCard.svelte';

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

describe('GroupFileCard', () => {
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
