import { describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { buildFileTree } from '#lib/review/fileTree.ts';
import ReviewFileTree from './reviewFileTree.svelte';

const nodes = buildFileTree(
  ['src/api/admin.ts', 'src/index.ts', 'README.md'].map((filename) => ({
    filename,
    status: 'modified' as const,
    additions: 1,
    deletions: 0,
    changes: 1,
  })),
);

const item = (name: string) => page.getByRole('button', { name, exact: true });

describe('ReviewFileTree', () => {
  it('reports the full path of a clicked file', async () => {
    const onselect = vi.fn();
    await render(ReviewFileTree, { nodes, onselect });
    await item('admin.ts').click();
    expect(onselect).toHaveBeenCalledExactlyOnceWith('src/api/admin.ts');
  });

  it('marks only the selected file as current', async () => {
    await render(ReviewFileTree, { nodes, selected: 'src/index.ts' });
    await expect
      .element(item('index.ts'))
      .toHaveAttribute('aria-current', 'true');
    await expect.element(item('admin.ts')).not.toHaveAttribute('aria-current');
  });

  it('hides and restores a folder without selecting anything', async () => {
    const onselect = vi.fn();
    await render(ReviewFileTree, { nodes, onselect });
    await item('src').click();
    await expect.element(item('admin.ts')).not.toBeInTheDocument();
    await expect.element(item('README.md')).toBeInTheDocument();
    await item('src').click();
    await expect.element(item('admin.ts')).toBeInTheDocument();
    expect(onselect).not.toHaveBeenCalled();
  });
});
