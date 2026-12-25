import type { DiffFile, ReviewThread } from '@lythium/api/types';
import { describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import DiffCard from '#components/diffCard/diffCard.svelte';
import pr185 from '#lib/highlight/fixtures/pr-185-command.json' with {
  type: 'json',
};

const file: DiffFile = {
  filename: pr185.filename,
  status: 'modified',
  additions: 18,
  deletions: 60,
  changes: 78,
  patch: pr185.patch,
};

const thread = (line: number, body: string): ReviewThread => ({
  id: `T_${line}`,
  path: file.filename,
  side: 'RIGHT',
  line,
  startSide: null,
  startLine: null,
  originalLine: line,
  originalStartLine: null,
  subjectType: 'LINE',
  isOutdated: false,
  isResolved: false,
  viewerCanReply: true,
  diffHunk: null,
  pending: false,
  comments: [
    {
      id: `C_${line}`,
      author: null,
      body,
      createdAt: '2026-12-24T00:00:00Z',
      updatedAt: '2026-12-24T00:00:00Z',
      lastEditedAt: null,
      pending: false,
      reviewId: null,
      replyToId: null,
      htmlUrl: null,
      viewerDidAuthor: false,
      viewerCanUpdate: false,
      viewerCanDelete: false,
    },
  ],
});

describe('inline comments in DiffCard', () => {
  it('shows each PR #185 thread right under its line', async () => {
    await render(DiffCard, {
      file,
      threads: pr185.comments.map((c) => thread(c.line, `About ${c.line}`)),
    });
    for (const { line, code } of pr185.comments) {
      const comment = page.getByText(`About ${line}`);
      await expect.element(comment, { timeout: 10_000 }).toBeVisible();
      const slot = comment.element().closest('[data-comment-slot]');
      expect(slot?.previousElementSibling?.textContent).toBe(code);
    }
  });

  it('sends a new comment to the clicked line, on its side', async () => {
    const oncomment = vi.fn(async () => ({ ok: true as const, data: null }));
    await render(DiffCard, { file, threads: [], oncomment });
    for (const [name, side, line] of [
      ['Comment on new line 57', 'RIGHT', 57],
      ['Comment on old line 37', 'LEFT', 37],
    ] as const) {
      await page
        .getByRole('button', { name, exact: true })
        .click({ timeout: 10_000 });
      await page.getByRole('textbox', { name }).fill('Hello');
      await page.getByRole('button', { name: 'Add comment' }).click();
      await expect
        .poll(() => oncomment.mock.lastCall)
        .toEqual([{ path: file.filename, side, line, body: 'Hello' }]);
      await expect
        .element(page.getByRole('textbox', { name }))
        .not.toBeInTheDocument();
    }
  });

  /** Tops of every row on one side. */
  const tops = (side: string) =>
    [...document.querySelectorAll(`.side.${side} [data-row]`)].map(
      (row) => row.getBoundingClientRect().top,
    );
  const expectLevel = () =>
    expect
      .poll(() => {
        const [left, right] = [tops('old'), tops('new')];
        return (
          left.length > 0 &&
          left.length === right.length &&
          left.every((top, i) => Math.abs(top - right[i]) < 0.5)
        );
      })
      .toBe(true);

  it('shows threads on their own side in side-by-side, rows level', async () => {
    await render(DiffCard, {
      file,
      layout: 'split',
      threads: [
        ...pr185.comments.map((c) => thread(c.line, `About ${c.line}`)),
        { ...thread(37, 'About old 37'), side: 'LEFT' as const },
      ],
    });
    for (const [text, side] of [
      ['About 45', 'new'],
      ['About 57', 'new'],
      ['About old 37', 'old'],
    ]) {
      const comment = page.getByText(text, { exact: true });
      await expect.element(comment, { timeout: 10_000 }).toBeVisible();
      expect(comment.element().closest('.side')?.classList).toContain(side);
    }
    for (const { line, code } of pr185.comments) {
      const slot = page
        .getByText(`About ${line}`, { exact: true })
        .element()
        .closest('[data-comment-slot]');
      expect(slot?.previousElementSibling?.textContent).toBe(code);
    }
    await expectLevel();
  });

  it('comments from either side in side-by-side, rows level', async () => {
    const oncomment = vi.fn(async () => ({ ok: true as const, data: null }));
    await render(DiffCard, { file, layout: 'split', threads: [], oncomment });
    // Old line 10 and new line 13 are the same unchanged line.
    for (const [name, side, line] of [
      ['Comment on old line 10', 'LEFT', 10],
      ['Comment on new line 13', 'RIGHT', 13],
      ['Comment on old line 37', 'LEFT', 37],
      ['Comment on new line 57', 'RIGHT', 57],
    ] as const) {
      await page
        .getByRole('button', { name, exact: true })
        .click({ timeout: 10_000 });
      await page.getByRole('textbox', { name }).fill('One\nTwo\nThree');
      await expectLevel();
      await page.getByRole('button', { name: 'Add comment' }).click();
      await expect
        .poll(() => oncomment.mock.lastCall)
        .toEqual([
          { path: file.filename, side, line, body: 'One\nTwo\nThree' },
        ]);
      await expect
        .element(page.getByRole('textbox', { name }))
        .not.toBeInTheDocument();
      await expectLevel();
    }
  });
});
