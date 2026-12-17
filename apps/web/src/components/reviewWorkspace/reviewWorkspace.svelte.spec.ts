import type { DiffFile } from '@lythium/api/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import ReviewWorkspace from './reviewWorkspace.svelte';

const file = (filename: string, changes = 1): DiffFile => ({
  filename,
  status: 'modified',
  additions: changes,
  deletions: 0,
  changes,
  patch: '@@ -0,0 +1 @@\n+line',
});

const files = [file('z.ts'), file('src/b.ts'), file('src/big.ts', 5000)];

const card = (path: string) =>
  document.getElementById(`file-${path}`) as HTMLDetailsElement | null;
const treeItem = (name: string) =>
  page.getByRole('button', { name, exact: true });

// The file tree is hidden on narrow screens, and Vitest's default is a phone.
beforeEach(() => page.viewport(1280, 800));

describe('ReviewWorkspace', () => {
  it('lists cards in the same order as the tree', async () => {
    await render(ReviewWorkspace, { files });
    expect([...document.querySelectorAll('details')].map((d) => d.id)).toEqual([
      'file-src/b.ts',
      'file-src/big.ts',
      'file-z.ts',
    ]);
    await expect
      .element(page.getByText('Showing 3 of 3 changed files.'))
      .toBeVisible();
  });

  it('filters the tree and the cards together', async () => {
    await render(ReviewWorkspace, { files });
    const input = page.getByPlaceholder('Filter files...');
    await input.fill('src/B.ts');
    await expect
      .element(page.getByText('Showing 1 of 3 changed files.'))
      .toBeVisible();
    await expect.element(treeItem('z.ts')).not.toBeInTheDocument();
    expect(card('z.ts')).toBeNull();

    await input.fill('nope');
    await expect
      .element(page.getByText('No changed files match “nope”.'))
      .toBeVisible();
  });

  it('opens a collapsed file picked in the tree and selects it', async () => {
    await render(ReviewWorkspace, { files });
    expect(card('src/big.ts')?.open).toBe(false);
    await treeItem('big.ts').click();
    await expect.poll(() => card('src/big.ts')?.open).toBe(true);
    await expect
      .element(treeItem('big.ts'))
      .toHaveAttribute('aria-current', 'true');
  });

  it('remembers a closed card while it is filtered out', async () => {
    await render(ReviewWorkspace, { files });
    card('z.ts')?.querySelector('summary')?.click();
    await expect.poll(() => card('z.ts')?.open).toBe(false);
    const input = page.getByPlaceholder('Filter files...');
    await input.fill('src');
    await expect.poll(() => card('z.ts')).toBeNull();
    await input.fill('');
    await expect.poll(() => card('z.ts')?.open).toBe(false);
    expect(card('src/b.ts')?.open).toBe(true);
  });

  it('says so when the PR has no files', async () => {
    await render(ReviewWorkspace, { files: [] });
    await expect
      .element(page.getByText(/no changed files to show/))
      .toBeVisible();
  });
});
