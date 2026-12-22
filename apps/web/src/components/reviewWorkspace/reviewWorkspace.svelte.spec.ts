import type { DiffFile } from '@lythium/api/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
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
const viewedBox = (path: string) =>
  page.getByRole('checkbox', { name: `Viewed: ${path}` });
const summary = (path: string) =>
  card(path)?.querySelector('summary') as HTMLElement;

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

  describe('Files sidebar', () => {
    const filesButton = () =>
      page.getByRole('button', { name: 'Files', includeHidden: true });
    // Also finds tree rows while the tree is hidden.
    const mountedItem = (name: string) =>
      page.getByRole('button', { name, exact: true, includeHidden: true });
    const sidebar = () =>
      document.querySelector('nav[aria-label="Changed files"]') as HTMLElement;
    const workspace = () =>
      document.querySelector('section.workspace') as HTMLElement;

    it('starts open and controls the tree', async () => {
      await render(ReviewWorkspace, { files });
      await expect
        .element(filesButton())
        .toHaveAttribute('aria-expanded', 'true');
      const id = filesButton().element().getAttribute('aria-controls');
      expect(id).toBeTruthy();
      const tree = document.getElementById(id as string);
      expect(tree?.contains(treeItem('b.ts').element())).toBe(true);
      await expect.element(treeItem('b.ts')).toBeVisible();
    });

    it('collapses and reopens from the keyboard', async () => {
      await render(ReviewWorkspace, { files });
      const id = filesButton().element().getAttribute('aria-controls');
      (filesButton().element() as HTMLElement).focus();
      await userEvent.keyboard('{Enter}');

      await expect
        .element(filesButton())
        .toHaveAttribute('aria-expanded', 'false');
      expect(filesButton().element().getAttribute('aria-controls')).toBe(id);
      expect(document.activeElement).toBe(filesButton().element());
      // Still mounted, but out of sight and out of the tab order.
      await expect.element(mountedItem('b.ts')).toBeInTheDocument();
      await expect.element(mountedItem('b.ts')).not.toBeVisible();
      await userEvent.tab();
      expect(document.activeElement).toBe(
        page.getByPlaceholder('Filter files...').element(),
      );

      (filesButton().element() as HTMLElement).focus();
      await userEvent.keyboard(' ');
      await expect
        .element(filesButton())
        .toHaveAttribute('aria-expanded', 'true');
      await expect.element(treeItem('b.ts')).toBeVisible();
      await userEvent.tab();
      expect(document.activeElement).not.toBe(
        page.getByPlaceholder('Filter files...').element(),
      );
    });

    it('gives the diffs the width it frees', async () => {
      await render(ReviewWorkspace, { files });
      const before = workspace().getBoundingClientRect().width;
      expect(sidebar().getBoundingClientRect().width).toBe(248);
      await filesButton().click();
      await expect
        .element(filesButton())
        .toHaveAttribute('aria-expanded', 'false');
      const rail = sidebar().getBoundingClientRect().width;
      expect(rail).toBeLessThan(120);
      // Only the label and its reopen icon are left in the rail.
      await expect.element(filesButton()).toHaveTextContent('Files');
      expect(filesButton().element().querySelector('svg')).toBeVisible();
      await expect.element(mountedItem('b.ts')).not.toBeVisible();
      expect(workspace().getBoundingClientRect().width).toBeCloseTo(
        before + 248 - rail,
        0,
      );
    });

    it('keeps folders, selection, filter, diffs and marks', async () => {
      const save = vi.fn(async () => {});
      await render(ReviewWorkspace, {
        files: [...files, file('lib/c.ts')],
        viewed: { paths: [], save },
      });
      await treeItem('b.ts').click();
      await treeItem('lib').click();
      await expect.element(treeItem('c.ts')).not.toBeInTheDocument();
      summary('src/big.ts').click();
      await expect.poll(() => card('src/big.ts')?.open).toBe(true);
      await viewedBox('src/b.ts').click();
      await expect.poll(() => card('src/b.ts')?.open).toBe(false);
      const input = page.getByPlaceholder('Filter files...');
      await input.fill('src');
      await expect
        .element(page.getByText('Showing 2 of 4 changed files.'))
        .toBeVisible();

      await filesButton().click();
      await expect.element(mountedItem('b.ts')).not.toBeVisible();
      await filesButton().click();

      await expect.element(treeItem('b.ts')).toBeVisible();
      await expect
        .element(treeItem('b.ts'))
        .toHaveAttribute('aria-current', 'true');
      await expect.element(input).toHaveValue('src');
      await expect
        .element(page.getByText('Showing 2 of 4 changed files.'))
        .toBeVisible();
      expect(card('src/big.ts')?.open).toBe(true);
      expect(card('src/b.ts')?.open).toBe(false);
      await expect.element(viewedBox('src/b.ts')).toBeChecked();
      expect(save).toHaveBeenCalledTimes(1);

      await input.fill('');
      await expect.element(treeItem('lib')).toBeVisible();
      await expect.element(treeItem('c.ts')).not.toBeInTheDocument();
    });

    it('stays hidden on narrow screens', async () => {
      await page.viewport(600, 800);
      await render(ReviewWorkspace, { files });
      await expect.element(filesButton()).not.toBeVisible();
      expect(sidebar().getBoundingClientRect().width).toBe(0);
      await expect
        .element(page.getByText('Showing 3 of 3 changed files.'))
        .toBeVisible();
    });
  });

  describe('compacted folders', () => {
    const nested = [
      file('src/lib/components/componentA/componentA.svelte'),
      file('src/lib/server/something-for-componentA.remote.ts'),
      {
        ...file('src/lib/server/renamed.ts'),
        status: 'renamed' as const,
        previous_filename: 'src/lib/server/legacy.ts',
      },
      file('README.md'),
    ];
    const input = () => page.getByPlaceholder('Filter files...');

    it('lists cards in tree order with full paths', async () => {
      await render(ReviewWorkspace, { files: nested });
      await expect.element(treeItem('src/lib')).toBeVisible();
      expect(
        [...document.querySelectorAll('details')].map((d) => d.id),
      ).toEqual([
        'file-src/lib/components/componentA/componentA.svelte',
        'file-src/lib/server/renamed.ts',
        'file-src/lib/server/something-for-componentA.remote.ts',
        'file-README.md',
      ]);
    });

    it('keeps diff cards when a folder is collapsed in the tree', async () => {
      await render(ReviewWorkspace, { files: nested });
      await treeItem('src/lib').click();
      await expect.element(treeItem('server')).not.toBeInTheDocument();
      expect(document.querySelectorAll('details')).toHaveLength(4);
    });

    it('keeps rows and collapsed folders through filter and clear', async () => {
      await render(ReviewWorkspace, { files: nested });
      await treeItem('components/componentA').click();
      await expect
        .element(treeItem('componentA.svelte'))
        .not.toBeInTheDocument();

      await input().fill('remote');
      await expect
        .element(page.getByText('Showing 1 of 4 changed files.'))
        .toBeVisible();
      // The remaining rows aren't merged into `src/lib/server`.
      await expect.element(treeItem('src/lib')).toBeVisible();
      await expect.element(treeItem('server')).toBeVisible();
      await expect
        .element(treeItem('components/componentA'))
        .not.toBeInTheDocument();

      await input().fill('componentA.svelte');
      await expect.element(treeItem('components/componentA')).toBeVisible();
      await expect
        .element(treeItem('componentA.svelte'))
        .not.toBeInTheDocument();

      await input().fill('');
      await expect
        .element(page.getByText('Showing 4 of 4 changed files.'))
        .toBeVisible();
      await expect
        .element(treeItem('componentA.svelte'))
        .not.toBeInTheDocument();
      await expect
        .element(treeItem('something-for-componentA.remote.ts'))
        .toBeVisible();
    });

    it('finds a renamed file by its previous name', async () => {
      await render(ReviewWorkspace, { files: nested });
      await input().fill('legacy');
      await expect
        .element(page.getByText('Showing 1 of 4 changed files.'))
        .toBeVisible();
      await expect.element(treeItem('renamed.ts')).toBeVisible();
      expect(card('src/lib/server/renamed.ts')).not.toBeNull();
    });

    it('selects a nested file and keeps its Viewed mark through filtering', async () => {
      const save = vi.fn(async () => {});
      const path = 'src/lib/server/something-for-componentA.remote.ts';
      await render(ReviewWorkspace, {
        files: nested,
        viewed: { paths: [], save },
      });
      await treeItem('something-for-componentA.remote.ts').click();
      await expect
        .element(treeItem('something-for-componentA.remote.ts'))
        .toHaveAttribute('aria-current', 'true');
      await viewedBox(path).click();
      expect(save).toHaveBeenCalledWith(path, true);
      await input().fill('README');
      await expect.poll(() => card(path)).toBeNull();
      await input().fill('');
      await expect.element(viewedBox(path)).toBeChecked();
      expect(card(path)?.open).toBe(false);
    });
  });

  it('says so when the PR has no files', async () => {
    await render(ReviewWorkspace, { files: [] });
    await expect
      .element(page.getByText(/no changed files to show/))
      .toBeVisible();
  });

  describe('layout', () => {
    const radio = (name: string) => page.getByRole('radio', { name });
    const layoutOf = (path: string) =>
      card(path)?.querySelector('.split')
        ? 'split'
        : card(path)?.querySelector('.lines')
          ? 'unified'
          : 'closed';

    it('starts unified and switches every card from the keyboard', async () => {
      await render(ReviewWorkspace, {
        files: [file('z.ts'), file('src/b.ts')],
      });
      await expect
        .element(page.getByRole('group', { name: 'Diff layout' }))
        .toBeVisible();
      await expect.element(radio('Unified')).toBeChecked();
      expect([layoutOf('z.ts'), layoutOf('src/b.ts')]).toEqual([
        'unified',
        'unified',
      ]);

      radio('Unified').element().focus();
      await userEvent.keyboard('{ArrowRight}');
      await expect.element(radio('Side-by-side')).toBeChecked();
      await expect.poll(() => layoutOf('z.ts')).toBe('split');
      expect(layoutOf('src/b.ts')).toBe('split');

      await userEvent.keyboard('{ArrowLeft}');
      await expect.element(radio('Unified')).toBeChecked();
      await expect.poll(() => layoutOf('z.ts')).toBe('unified');
    });

    it('keeps highlighted tokens when switching', async () => {
      await render(ReviewWorkspace, {
        files: [
          {
            ...file('src/a.ts'),
            additions: 1,
            deletions: 1,
            changes: 2,
            patch: '@@ -1,2 +1,2 @@\n keep\n-before\n+after',
          },
        ],
      });
      const codes = () =>
        [...document.querySelectorAll('.diff-line .code')].map(
          (code) => code.innerHTML,
        );
      await expect
        .poll(() => document.querySelectorAll('.token').length, {
          timeout: 10_000,
        })
        .toBe(3);
      const [keep, before, after] = codes();

      await page.getByText('Side-by-side', { exact: true }).click();
      await expect.poll(() => layoutOf('src/a.ts')).toBe('split');
      // Straight away, not after highlighting again.
      // Old side, then new side.
      expect(codes()).toEqual([keep, before, keep, after]);

      await page.getByText('Unified', { exact: true }).click();
      await expect.poll(() => layoutOf('src/a.ts')).toBe('unified');
      expect(codes()).toEqual([keep, before, after]);
    });

    it('keeps the filter, selection, open files and marks', async () => {
      const save = vi.fn(async () => {});
      await render(ReviewWorkspace, {
        files: [...files, file('src/c.ts'), file('src/huge.ts', 5000)],
        viewed: { paths: [], save },
      });
      const input = page.getByPlaceholder('Filter files...');
      await input.fill('src');
      await expect.poll(() => card('z.ts')).toBeNull();
      await treeItem('big.ts').click();
      await expect.poll(() => card('src/big.ts')?.open).toBe(true);
      summary('src/b.ts').click();
      await expect.poll(() => card('src/b.ts')?.open).toBe(false);
      await viewedBox('src/c.ts').click();
      await expect.poll(() => card('src/c.ts')?.open).toBe(false);
      const before = ['src/b.ts', 'src/big.ts', 'src/c.ts', 'src/huge.ts'].map(
        card,
      );

      await page.getByText('Side-by-side', { exact: true }).click();
      await expect.element(radio('Side-by-side')).toBeChecked();
      await expect.poll(() => layoutOf('src/big.ts')).toBe('split');
      expect(
        ['src/b.ts', 'src/big.ts', 'src/c.ts', 'src/huge.ts'].map(card),
      ).toEqual(before);
      await expect.element(input).toHaveValue('src');
      expect(card('z.ts')).toBeNull();
      await expect
        .element(treeItem('big.ts'))
        .toHaveAttribute('aria-current', 'true');
      expect(card('src/b.ts')?.open).toBe(false);
      expect(card('src/c.ts')?.open).toBe(false);
      await expect.element(viewedBox('src/c.ts')).toBeChecked();
      expect(card('src/huge.ts')?.open).toBe(false);
      expect(save).toHaveBeenCalledTimes(1);

      // Cards opened later use the current layout too.
      summary('src/b.ts').click();
      await expect.poll(() => layoutOf('src/b.ts')).toBe('split');
    });

    it.each(['light', 'dark'])(
      'tells the chosen layout apart from keyboard focus in %s',
      async (scheme) => {
        await render(ReviewWorkspace, { files: [file('z.ts')] });
        document.body.style.colorScheme = scheme;
        const label = (name: string) =>
          radio(name).element().closest('label') as HTMLElement;
        const [chosen, other] = [label('Unified'), label('Side-by-side')];
        const bg = (el: HTMLElement) => getComputedStyle(el).backgroundColor;
        const fill = bg(chosen);
        expect(fill).not.toBe(bg(other));
        expect(getComputedStyle(chosen).color).not.toBe(
          getComputedStyle(other).color,
        );

        radio('Unified').element().focus();
        await userEvent.keyboard('{ArrowRight}');
        await expect.element(radio('Side-by-side')).toBeChecked();
        // Focus moved with the choice: a focus ring on top of the fill.
        const focused = getComputedStyle(other);
        expect(focused.outlineStyle).toBe('solid');
        expect(focused.outlineColor).not.toBe(focused.backgroundColor);
        expect(focused.backgroundColor).toBe(fill);
        expect(getComputedStyle(chosen).outlineStyle).toBe('none');
        document.body.style.colorScheme = '';
      },
    );
  });

  describe('Viewed marks', () => {
    const marks = (paths: string[] = [], save = vi.fn(async () => {})) => ({
      paths,
      save,
    });

    it('has no checkboxes without marks', async () => {
      await render(ReviewWorkspace, { files });
      expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    });

    it('collapses only the ticked file and saves the mark', async () => {
      const viewed = marks();
      await render(ReviewWorkspace, { files, viewed });
      await viewedBox('z.ts').click();
      await expect.poll(() => card('z.ts')?.open).toBe(false);
      expect(viewed.save).toHaveBeenCalledWith('z.ts', true);
      expect(card('src/b.ts')?.open).toBe(true);
      await expect.element(viewedBox('src/b.ts')).not.toBeChecked();
      expect(card('src/big.ts')?.open).toBe(false);
    });

    it('clears a mark and reopens the file', async () => {
      const viewed = marks(['z.ts']);
      await render(ReviewWorkspace, { files, viewed });
      expect(card('z.ts')?.open).toBe(false);
      await viewedBox('z.ts').click();
      expect(viewed.save).toHaveBeenCalledWith('z.ts', false);
      await expect.poll(() => card('z.ts')?.open).toBe(true);
      await expect.element(viewedBox('z.ts')).not.toBeChecked();
    });

    it('keeps the disclosure and the mark independent', async () => {
      const viewed = marks(['z.ts']);
      await render(ReviewWorkspace, { files, viewed });
      // Reopening a viewed file keeps it viewed.
      summary('z.ts').focus();
      await userEvent.keyboard('{Enter}');
      await expect.poll(() => card('z.ts')?.open).toBe(true);
      await expect.element(viewedBox('z.ts')).toBeChecked();
      // Closing an unviewed file doesn't mark it.
      summary('src/b.ts').click();
      await expect.poll(() => card('src/b.ts')?.open).toBe(false);
      await expect.element(viewedBox('src/b.ts')).not.toBeChecked();
      expect(viewed.save).not.toHaveBeenCalled();
    });

    it('opens a viewed file picked in the tree without unmarking it', async () => {
      const viewed = marks(['src/b.ts']);
      await render(ReviewWorkspace, { files, viewed });
      expect(card('src/b.ts')?.open).toBe(false);
      await treeItem('b.ts').click();
      await expect.poll(() => card('src/b.ts')?.open).toBe(true);
      await expect.element(viewedBox('src/b.ts')).toBeChecked();
      expect(viewed.save).not.toHaveBeenCalled();
    });

    it('keeps marks while files are filtered out', async () => {
      await render(ReviewWorkspace, { files, viewed: marks() });
      await viewedBox('z.ts').click();
      const input = page.getByPlaceholder('Filter files...');
      await input.fill('src');
      await expect.poll(() => card('z.ts')).toBeNull();
      await input.fill('');
      await expect.element(viewedBox('z.ts')).toBeChecked();
      expect(card('z.ts')?.open).toBe(false);
    });

    it('keeps the large-diff default for unviewed files', async () => {
      await render(ReviewWorkspace, { files, viewed: marks(['z.ts']) });
      expect(card('src/big.ts')?.open).toBe(false);
      expect(card('src/b.ts')?.open).toBe(true);
    });

    it('restores the file and says so when saving fails', async () => {
      const save = vi.fn(async () => {
        throw new Error('down');
      });
      await render(ReviewWorkspace, { files, viewed: marks([], save) });
      await viewedBox('z.ts').click();
      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('Couldn’t save z.ts as viewed. Try again.');
      await expect.element(viewedBox('z.ts')).not.toBeChecked();
      expect(card('z.ts')?.open).toBe(true);
    });

    it('keeps a failed clear marked and collapsed', async () => {
      const save = vi.fn(async () => {
        throw new Error('down');
      });
      await render(ReviewWorkspace, { files, viewed: marks(['z.ts'], save) });
      await viewedBox('z.ts').click();
      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('Couldn’t save z.ts as not viewed. Try again.');
      await expect.element(viewedBox('z.ts')).toBeChecked();
      expect(card('z.ts')?.open).toBe(false);
    });

    it('ignores clicks until the previous change has saved', async () => {
      let finish = () => {};
      const save = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      await render(ReviewWorkspace, { files, viewed: marks([], save) });
      await viewedBox('z.ts').click();
      await viewedBox('z.ts').click({ force: true });
      expect(save).toHaveBeenCalledTimes(1);
      await expect.element(viewedBox('z.ts')).toBeChecked();
      finish();
      await expect
        .element(viewedBox('z.ts'))
        .not.toHaveAttribute('aria-disabled');
    });

    it('shows why marks are off', async () => {
      await render(ReviewWorkspace, {
        files,
        viewedNotice: 'Viewed marks are unavailable right now.',
      });
      await expect
        .element(page.getByText('Viewed marks are unavailable right now.'))
        .toBeVisible();
    });
  });
});
