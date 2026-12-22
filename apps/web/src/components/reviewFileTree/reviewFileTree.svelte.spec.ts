import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { buildFileTree } from '#lib/review/fileTree.ts';
import ReviewFileTree from './reviewFileTree.svelte';

const tree = (filenames: string[]) =>
  buildFileTree(
    filenames.map((filename) => ({
      filename,
      status: 'modified' as const,
      additions: 1,
      deletions: 0,
      changes: 1,
    })),
  );

const nodes = tree(['src/api/admin.ts', 'src/index.ts', 'README.md']);
const compact = tree([
  'src/lib/components/componentA/componentA.svelte',
  'src/lib/server/something-for-componentA.remote.ts',
]);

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

  describe('compacted folders', () => {
    const indent = (name: string) =>
      (item(name).element() as HTMLElement).style.paddingLeft;

    it('shows a single-folder chain as one row with files beneath', async () => {
      await render(ReviewFileTree, { nodes: compact });
      const rows = [...document.querySelectorAll('button')].map((b) => [
        b.textContent?.trim(),
        b.style.paddingLeft,
      ]);
      expect(rows).toEqual([
        ['src/lib', '12px'],
        ['components/componentA', '24px'],
        ['componentA.svelte', '36px'],
        ['server', '24px'],
        ['something-for-componentA.remote.ts', '36px'],
      ]);
      expect(indent('server')).toBe('24px');
    });

    it('reports the full path of a file under a compacted row', async () => {
      const onselect = vi.fn();
      await render(ReviewFileTree, { nodes: compact, onselect });
      await item('componentA.svelte').click();
      expect(onselect).toHaveBeenCalledExactlyOnceWith(
        'src/lib/components/componentA/componentA.svelte',
      );
    });

    it('collapses a compacted row and selects files from the keyboard', async () => {
      const onselect = vi.fn();
      await render(ReviewFileTree, { nodes: compact, onselect });
      (item('components/componentA').element() as HTMLElement).focus();
      await userEvent.keyboard('{Enter}');
      await expect.element(item('componentA.svelte')).not.toBeInTheDocument();
      await expect.element(item('server')).toBeInTheDocument();
      await userEvent.keyboard(' ');
      await expect.element(item('componentA.svelte')).toBeInTheDocument();
      expect(onselect).not.toHaveBeenCalled();

      await userEvent.tab();
      await expect.element(item('componentA.svelte')).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(onselect).toHaveBeenCalledExactlyOnceWith(
        'src/lib/components/componentA/componentA.svelte',
      );
    });

    it('hides everything under a collapsed top row', async () => {
      await render(ReviewFileTree, { nodes: compact });
      await item('src/lib').click();
      expect(document.querySelectorAll('button')).toHaveLength(1);
      await item('src/lib').click();
      await expect.element(item('server')).toBeInTheDocument();
    });
  });
});
