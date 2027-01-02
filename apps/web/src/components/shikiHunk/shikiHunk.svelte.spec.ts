import type { DiffFile, ReviewThread } from '@lythium/api/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import DiffCard from '#components/diffCard/diffCard.svelte';
import pr185 from '#lib/highlight/fixtures/pr-185-command.json' with {
  type: 'json',
};
import { getDiffHighlighter } from '#lib/highlight/highlighter.ts';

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
      bodyHtml: '',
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
  afterEach(() => vi.restoreAllMocks());

  it('does not highlight again when a thread gets a reply', async () => {
    const renderRows = vi.spyOn(await getDiffHighlighter(), 'renderRows');
    const first = thread(57, 'First');
    const { rerender } = await render(DiffCard, { file, threads: [first] });
    await expect
      .element(page.getByText('First'), { timeout: 10_000 })
      .toBeVisible();
    const calls = renderRows.mock.calls.length;
    const reply = { ...first.comments[0], id: 'C_reply', body: 'A reply' };
    await rerender({
      // Refreshed data brings a new object for the same file.
      file: { ...file },
      threads: [{ ...first, comments: [...first.comments, reply] }],
    });
    await expect.element(page.getByText('A reply')).toBeVisible();
    // Another render would only reach the highlighter a few tasks later.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(renderRows).toHaveBeenCalledTimes(calls);
  });

  it('cancels pending highlighting when it is unmounted', async () => {
    const renderRows = vi
      .spyOn(await getDiffHighlighter(), 'renderRows')
      .mockReturnValue(new Promise(() => {}));
    const { unmount } = await render(DiffCard, { file, threads: [] });
    await expect.poll(() => renderRows.mock.calls.length).toBeGreaterThan(0);
    const signals = renderRows.mock.calls.map(
      ([, , , options]) => options?.signal,
    );
    expect(signals.every((signal) => signal?.aborted === false)).toBe(true);
    await unmount();
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
  });

  it('keeps an open draft, and focus, when its hunk is redrawn', async () => {
    const oncomment = vi.fn(async () => ({ ok: true as const, data: null }));
    const { rerender } = await render(DiffCard, {
      file,
      threads: [],
      oncomment,
    });
    const name = 'Comment on new line 57';
    await page
      .getByRole('button', { name, exact: true })
      .click({ timeout: 10_000 });
    const field = page.getByRole('textbox', { name });
    await field.fill('Unsaved');
    await rerender({ threads: [thread(57, 'Just saved')] });
    await expect.element(page.getByText('Just saved')).toBeVisible();
    await expect.element(field).toHaveValue('Unsaved');
    await expect.element(field).toHaveFocus();
    await page.getByRole('button', { name: 'Add comment' }).click();
    await expect.poll(() => oncomment.mock.calls.length).toBe(1);
  });

  it('keeps the composer while its comment is saving', async () => {
    let finish = (_: {
      ok: false;
      error: { status: number; message: string };
    }) => {};
    const oncomment = () =>
      new Promise<Parameters<typeof finish>[0]>((resolve) => {
        finish = resolve;
      });
    await render(DiffCard, { file, threads: [], oncomment });
    const name = 'Comment on new line 57';
    await page
      .getByRole('button', { name, exact: true })
      .click({ timeout: 10_000 });
    await page.getByRole('textbox', { name }).fill('Hello');
    await page.getByRole('button', { name: 'Add comment' }).click();
    await page
      .getByRole('button', { name: 'Comment on new line 56', exact: true })
      .click();
    finish({ ok: false, error: { status: 500, message: 'Not saved' } });
    await expect.element(page.getByText('Not saved')).toBeVisible();
    await expect
      .element(page.getByRole('textbox', { name }))
      .toHaveValue('Hello');
  });

  it('keeps a reply draft, and focus, when its hunk is redrawn', async () => {
    const first = thread(57, 'First');
    const onreply = vi.fn(async () => ({ ok: true as const, data: null }));
    const { rerender } = await render(DiffCard, {
      file,
      threads: [first],
      onreply,
    });
    const field = page
      .getByRole('region', { name: 'Review thread on line 57' })
      .getByRole('textbox');
    await expect.element(field, { timeout: 10_000 }).toBeVisible();
    await field.fill('Unsent');
    await rerender({ threads: [first, thread(56, 'Another')] });
    await expect.element(page.getByText('Another')).toBeVisible();
    await expect.element(field).toHaveValue('Unsent');
    await expect.element(field).toHaveFocus();
  });

  it('keeps a draft when "+" is clicked again, there or elsewhere', async () => {
    const oncomment = async () => ({ ok: true as const, data: null });
    await render(DiffCard, { file, threads: [], oncomment });
    const add = (line: number) =>
      page.getByRole('button', {
        name: `Comment on new line ${line}`,
        exact: true,
      });
    const field = (line: number) =>
      page.getByRole('textbox', { name: `Comment on new line ${line}` });
    await add(57).click({ timeout: 10_000 });
    await field(57).fill('Draft');
    await add(56).click();
    await expect.element(field(56)).toHaveFocus();
    await add(57).click();
    await expect.element(field(57)).toHaveValue('Draft');
    await expect.element(field(57)).toHaveFocus();
    // An empty one closes.
    await add(56).click();
    await expect.element(field(56)).not.toBeInTheDocument();
    await expect.element(field(57)).toHaveValue('Draft');
  });

  it('can be retried when saving throws', async () => {
    const oncomment = vi.fn().mockRejectedValue(new Error('bad response'));
    await render(DiffCard, { file, threads: [], oncomment });
    const name = 'Comment on new line 57';
    await page
      .getByRole('button', { name, exact: true })
      .click({ timeout: 10_000 });
    await page.getByRole('textbox', { name }).fill('Hello');
    await page.getByRole('button', { name: 'Add comment' }).click();
    await expect.element(page.getByText(/Something went wrong/)).toBeVisible();
    await expect.element(page.getByRole('textbox', { name })).toBeEnabled();
  });

  it('says so when threads cannot be drawn, and tries again', async () => {
    vi.spyOn(await getDiffHighlighter(), 'renderRows').mockRejectedValue(
      new Error('no chunk'),
    );
    const patch = '@@ -1 +1 @@\n-old\n+new';
    await render(DiffCard, {
      file: { ...file, patch },
      threads: [thread(1, 'About it')],
    });
    await expect.element(page.getByRole('alert')).toBeVisible();
    expect(document.querySelectorAll('.diff-line').length).toBe(2);
    vi.restoreAllMocks();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.element(page.getByText('About it')).toBeVisible();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['no patch', undefined],
    ['a patch without the line', '@@ -1 +1 @@\n-old\n+new'],
  ])('lists a thread after the diff given %s', async (_, patch) => {
    await render(DiffCard, {
      file: { ...file, patch },
      threads: [thread(57, 'Elsewhere')],
    });
    await expect
      .element(page.getByText('Comments on lines not shown here'))
      .toBeVisible();
    await expect.element(page.getByText('Elsewhere')).toBeVisible();
  });

  it("leaves the rows' colors showing through Shiki's background", async () => {
    const { container } = await render(DiffCard, { file, threads: [] });
    await expect
      .poll(() => container.querySelector('.shiki-hunk pre'), {
        timeout: 10_000,
      })
      .toBeTruthy();
    const pre = container.querySelector<HTMLElement>('.shiki-hunk pre');
    expect(pre?.style.backgroundColor).toBe('');
    expect(pre && getComputedStyle(pre).backgroundColor).toBe(
      'rgba(0, 0, 0, 0)',
    );
    // The theme's text color still applies.
    expect(pre?.style.color).not.toBe('');
  });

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
