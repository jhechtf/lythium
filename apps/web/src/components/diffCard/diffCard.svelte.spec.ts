import type { DiffFile } from '@lythium/api/types';
import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import DiffCard, { LARGE_DIFF_LINES } from './diffCard.svelte';

const file = (extra: Partial<DiffFile> = {}): DiffFile => ({
  filename: 'src/admin.ts',
  status: 'modified',
  additions: 1,
  deletions: 1,
  changes: 2,
  patch: '@@ -18,2 +18,2 @@ setup()\n keep\n-before\n+after',
  ...extra,
});

const rows = () => [...document.querySelectorAll<HTMLElement>('.diff-line')];
const details = () => document.querySelector('details') as HTMLDetailsElement;
const checkbox = () =>
  page.getByRole('checkbox', { name: 'Viewed: src/admin.ts' });

describe('DiffCard', () => {
  it('shows the header, hunk line and numbered rows', async () => {
    await render(DiffCard, { file: file() });
    await expect.element(page.getByText('admin.ts')).toBeVisible();
    await expect
      .element(page.getByText('@@ -18,2 +18,2 @@ setup()'))
      .toBeVisible();
    expect(
      rows().map((row) => [
        row.dataset.type,
        row.querySelector('.old')?.textContent,
        row.querySelector('.new')?.textContent,
        row.querySelector('.code')?.textContent,
      ]),
    ).toEqual([
      ['context', '18', '18', 'keep'],
      ['removed', '19', '', 'before'],
      ['added', '', '19', 'after'],
    ]);
  });

  it('highlights code after first showing it as plain text', async () => {
    await render(DiffCard, { file: file() });
    const coordinates = () =>
      rows().map((row) => [
        row.dataset.type,
        row.querySelector('.old')?.textContent,
        row.querySelector('.new')?.textContent,
        row.querySelector('.code')?.textContent,
      ]);
    const before = coordinates();
    expect(document.querySelectorAll('.token')).toHaveLength(0);

    await expect
      .poll(() => document.querySelectorAll('.token').length, {
        timeout: 10_000,
      })
      .toBeGreaterThan(0);
    // Highlighting changes neither the rows, their numbers nor their text.
    expect(coordinates()).toEqual(before);
  });

  it('leaves files without a grammar as plain text', async () => {
    await render(DiffCard, { file: file({ filename: 'notes.unknownext' }) });
    // A known file in the same page proves the highlighter has had time to run.
    await render(DiffCard, { file: file() });
    await expect
      .poll(() => document.querySelectorAll('.token').length, {
        timeout: 10_000,
      })
      .toBeGreaterThan(0);
    const plain = rows().slice(0, 3);
    expect(plain.every((row) => !row.querySelector('.token'))).toBe(true);
    expect(plain.map((row) => row.querySelector('.code')?.textContent)).toEqual(
      ['keep', 'before', 'after'],
    );
  });

  it('collapses and reopens from the header', async () => {
    await render(DiffCard, { file: file() });
    const header = page.getByText('admin.ts');
    await header.click();
    await expect.poll(() => rows().length).toBe(0);
    await header.click();
    await expect.poll(() => rows().length).toBe(3);
  });

  it('starts large diffs collapsed', async () => {
    await render(DiffCard, { file: file({ changes: LARGE_DIFF_LINES + 1 }) });
    expect(document.querySelector('details')?.open).toBe(false);
    expect(rows()).toHaveLength(0);
  });

  it('scrolls long lines instead of cutting them off', async () => {
    const long = 'x'.repeat(2000);
    await render(DiffCard, {
      file: file({ patch: `@@ -0,0 +1 @@\n+${long}` }),
    });
    const scroller = page.getByRole('region').element();
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    const code = document.querySelector('.code') as HTMLElement;
    expect(code.scrollWidth).toBeLessThanOrEqual(code.clientWidth);
  });

  it.each([
    [{ status: 'added', changes: 0 }, /may be binary or empty/],
    [{ changes: 9000, open: true }, /did not include this diff/],
    [
      { status: 'renamed', changes: 0, previous_filename: 'src/old.ts' },
      /renamed without changes/,
    ],
  ] as const)('explains a missing patch: %j', async (extra, message) => {
    await render(DiffCard, {
      file: file({ ...extra, patch: undefined }),
      open: true,
    });
    await expect.element(page.getByText(message)).toBeVisible();
  });

  describe('side-by-side layout', () => {
    // Replacement, uneven run, context break and a second hunk.
    const patch = [
      '@@ -18,4 +18,4 @@ setup()',
      ' keep',
      '-before',
      '-gone',
      '+after',
      ' middle',
      '+extra',
      '@@ -40 +40,2 @@ later()',
      ' tail',
      '+new',
    ].join('\n');

    /** One side's rows (hunk bands included), in order. */
    const side = (name: 'old' | 'new') =>
      [
        ...(document.querySelector(`.side.${name} .lines`)?.children ?? []),
      ] as HTMLElement[];

    /** Each row as [left, right]: `type number code`, or null for a blank. */
    const pairs = () => {
      const describe = (cell: HTMLElement) => {
        if (cell.classList.contains('blank')) return null;
        const number = cell.querySelector('.number')?.textContent;
        return `${cell.dataset.type} ${number} ${cell.querySelector('.code')?.textContent}`;
      };
      const lines = (name: 'old' | 'new') =>
        side(name).filter((el) => !el.classList.contains('hunk'));
      const [left, right] = [lines('old'), lines('new')];
      expect(left).toHaveLength(right.length);
      return left.map((cell, i) => [describe(cell), describe(right[i])]);
    };

    it('lines old lines up on the left and new lines on the right', async () => {
      await render(DiffCard, { file: file({ patch }), layout: 'split' });
      await expect
        .element(page.getByText('@@ -18,4 +18,4 @@ setup()'))
        .toBeVisible();
      await expect
        .element(page.getByText('@@ -40 +40,2 @@ later()'))
        .toBeVisible();
      expect(pairs()).toEqual([
        ['context 18 keep', 'context 18 keep'],
        ['removed 19 before', 'added 19 after'],
        ['removed 20 gone', null],
        ['context 21 middle', 'context 20 middle'],
        [null, 'added 21 extra'],
        ['context 40 tail', 'context 40 tail'],
        [null, 'added 41 new'],
      ]);
      // Both sides stay level row by row, hunk bands included.
      const [left, right] = [side('old'), side('new')];
      expect(left).toHaveLength(9);
      left.forEach((cell, i) => {
        const [l, r] = [cell, right[i]].map((el) => el.getBoundingClientRect());
        expect([l.top, l.height]).toEqual([r.top, r.height]);
      });
      const [oldSide, newSide] = ['Old', 'New'].map((name) =>
        page
          .getByRole('region', { name: `${name} version of src/admin.ts` })
          .element()
          .getBoundingClientRect(),
      );
      expect(oldSide.right).toBeLessThanOrEqual(newSide.left);
      // The header reads once.
      expect(right[0]).toHaveAttribute('aria-hidden', 'true');
      expect(right[0].textContent?.trim()).toBe('');
    });

    it('highlights each side with its original row tokens', async () => {
      await render(DiffCard, { file: file(), layout: 'split' });
      await expect
        .poll(() => rows().filter((r) => r.querySelector('.token')).length, {
          timeout: 10_000,
        })
        .toBe(4);
      expect(pairs()).toEqual([
        ['context 18 keep', 'context 18 keep'],
        ['removed 19 before', 'added 19 after'],
      ]);
    });

    it('leaves files without a grammar as plain text', async () => {
      await render(DiffCard, {
        file: file({ filename: 'notes.unknownext' }),
        layout: 'split',
      });
      await render(DiffCard, { file: file(), layout: 'split' });
      await expect
        .poll(() => document.querySelectorAll('.token').length, {
          timeout: 10_000,
        })
        .toBeGreaterThan(0);
      const plain = rows().slice(0, 4);
      expect(plain.every((row) => !row.querySelector('.token'))).toBe(true);
      expect(
        plain.map((row) => row.querySelector('.code')?.textContent),
      ).toEqual(['keep', 'before', 'keep', 'after']);
    });

    it('scrolls long lines instead of cutting them off', async () => {
      const long = 'x'.repeat(2000);
      await render(DiffCard, {
        file: file({ patch: `@@ -1 +1 @@\n-short\n+${long}` }),
        layout: 'split',
      });
      // Only the side with the long line scrolls; the other stays in view.
      const old = page
        .getByRole('region', { name: 'Old version of src/admin.ts' })
        .element();
      const next = page
        .getByRole('region', { name: 'New version of src/admin.ts' })
        .element();
      expect(next.scrollWidth).toBeGreaterThan(next.clientWidth);
      expect(old.scrollWidth).toBe(old.clientWidth);
      expect(old.getBoundingClientRect().width).toBeCloseTo(
        next.getBoundingClientRect().width,
        0,
      );
      for (const code of document.querySelectorAll<HTMLElement>('.code')) {
        expect(code.scrollWidth).toBeLessThanOrEqual(code.clientWidth);
      }
      // Each side scrolls from the keyboard.
      expect([old.tabIndex, next.tabIndex]).toEqual([0, 0]);
    });

    it('keeps the rename note', async () => {
      await render(DiffCard, {
        file: file({ status: 'renamed', previous_filename: 'src/old.ts' }),
        layout: 'split',
      });
      await expect.element(page.getByText(/Renamed from/)).toBeVisible();
      expect(pairs()).toHaveLength(2);
    });

    it.each([
      [{ status: 'added', changes: 0 }, /may be binary or empty/],
      [{ changes: 9000 }, /did not include this diff/],
      [
        { status: 'renamed', changes: 0, previous_filename: 'src/old.ts' },
        /renamed without changes/,
      ],
    ] as const)('explains a missing patch: %j', async (extra, message) => {
      await render(DiffCard, {
        file: file({ ...extra, patch: undefined }),
        open: true,
        layout: 'split',
      });
      await expect.element(page.getByText(message)).toBeVisible();
    });
  });

  describe('Viewed checkbox', () => {
    it('is left out without a handler', async () => {
      await render(DiffCard, { file: file() });
      expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    });

    it('collapses the diff when ticked, keeping the header', async () => {
      const onviewedchange = vi.fn();
      await render(DiffCard, { file: file(), onviewedchange });
      await checkbox().click();
      expect(onviewedchange).toHaveBeenCalledWith(true);
      await expect.poll(() => details().open).toBe(false);
      await expect.element(page.getByText('admin.ts')).toBeVisible();
      await expect.element(checkbox()).toBeVisible();
    });

    it('starts viewed files collapsed and clears without reopening', async () => {
      const onviewedchange = vi.fn();
      await render(DiffCard, { file: file(), viewed: true, onviewedchange });
      expect(details().open).toBe(false);
      await expect.element(checkbox()).toBeChecked();
      await checkbox().click();
      expect(onviewedchange).toHaveBeenCalledWith(false);
      expect(details().open).toBe(false);
    });

    it('toggles from the keyboard without touching the disclosure', async () => {
      const onviewedchange = vi.fn();
      await render(DiffCard, {
        file: file(),
        viewed: true,
        open: true,
        onviewedchange,
      });
      checkbox().element().focus();
      await userEvent.keyboard(' ');
      expect(onviewedchange).toHaveBeenCalledWith(false);
      expect(details().open).toBe(true);
      expect(document.activeElement).toBe(checkbox().element());
    });

    it('opens a viewed file from the header without unmarking it', async () => {
      const onviewedchange = vi.fn();
      await render(DiffCard, { file: file(), viewed: true, onviewedchange });
      await page.getByText('admin.ts').click();
      await expect.poll(() => rows().length).toBe(3);
      await expect.element(checkbox()).toBeChecked();
      expect(onviewedchange).not.toHaveBeenCalled();
    });

    it('ignores clicks while a change is saving', async () => {
      const onviewedchange = vi.fn();
      await render(DiffCard, {
        file: file(),
        onviewedchange,
        viewedBusy: true,
      });
      await checkbox().click({ force: true });
      expect(onviewedchange).not.toHaveBeenCalled();
      await expect.element(checkbox()).not.toBeChecked();
      await expect.element(checkbox()).toHaveAttribute('aria-disabled', 'true');
    });
  });

  it.each([
    ['unified', undefined],
    ['split', undefined],
    ['unified', []],
    ['split', []],
  ] as const)(
    'keeps the sticky title above the %s rows (threads: %j)',
    async (layout, threads) => {
      const patch = `@@ -0,0 +1,200 @@\n${'+const a = 1;\n'.repeat(200).trimEnd()}`;
      await render(DiffCard, {
        file: file({ patch }),
        layout,
        threads: threads && [...threads],
        oncomment: async () => ({ ok: true, data: null }),
      });
      const row = threads ? '[data-row="100"]' : '.diff-line:nth-child(100)';
      await expect
        .poll(() => document.querySelector(row), { timeout: 10_000 })
        .not.toBeNull();
      document.querySelector(row)?.scrollIntoView({ block: 'start' });
      const summary = document.querySelector('summary') as HTMLElement;
      const box = summary.getBoundingClientRect();
      const y = box.top + box.height / 2;
      expect(box.top).toBeGreaterThanOrEqual(-1);
      expect(box.top).toBeLessThan(5);
      // The gutter, where the comment button sits, and the code.
      for (const x of [box.left + 8, box.left + 30, box.left + 150]) {
        expect(summary.contains(document.elementFromPoint(x, y))).toBe(true);
      }
      window.scrollTo(0, 0);
    },
  );
});
