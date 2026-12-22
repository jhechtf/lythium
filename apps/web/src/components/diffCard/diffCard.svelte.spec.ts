import type { DiffFile } from '@lythium/api/types';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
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
});
