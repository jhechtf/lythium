import { GitMergeIcon } from 'lucide-svelte';
import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import CommandPalette, {
  type CommandPaletteCommand,
  type CommandPaletteFile,
} from './commandPalette.svelte';

const recentFiles: CommandPaletteFile[] = [
  { id: 'file:a', path: 'src/a.ts' },
  { id: 'file:b', path: 'src/b.ts' },
];

const commands: CommandPaletteCommand[] = [
  { id: 'merge', title: 'Merge', icon: GitMergeIcon, shortcut: ['⌘', 'M'] },
  { id: 'comment', title: 'Comment' },
];

describe('CommandPalette', () => {
  it('renders the search input, both sections and the footer hints', async () => {
    render(CommandPalette, { recentFiles, commands });
    const input = page.getByRole('combobox', { name: 'Search' });
    await expect
      .element(input)
      .toHaveAttribute('placeholder', 'Search files, commands, jump to line…');
    await expect
      .element(page.getByRole('group', { name: 'Recent Files' }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole('group', { name: 'Commands' }))
      .toBeInTheDocument();
    await expect.element(page.getByRole('option')).toHaveLength(4);
    await expect.element(page.getByText('Navigate')).toBeInTheDocument();
    await expect.element(page.getByText('Close')).toBeInTheDocument();
  });

  it('marks the supplied active result and points the input at it', async () => {
    render(CommandPalette, { recentFiles, commands, activeId: 'file:a' });
    const active = page.getByRole('option', { name: /src\/a\.ts/ });
    await expect.element(active).toHaveAttribute('aria-selected', 'true');
    await expect.element(active).toHaveTextContent('src/a.ts ↵ Open');
    await expect
      .element(page.getByRole('option', { name: /src\/b\.ts/ }))
      .toHaveAttribute('aria-selected', 'false');
    const id = active.element().id;
    await expect
      .element(page.getByRole('combobox'))
      .toHaveAttribute('aria-activedescendant', id);
  });

  it('leaves aria-activedescendant unset without a matching active result', async () => {
    render(CommandPalette, { recentFiles, commands, activeId: 'missing' });
    await expect
      .element(page.getByRole('combobox'))
      .not.toHaveAttribute('aria-activedescendant');
  });

  it('hides Recent Files when there are none', async () => {
    render(CommandPalette, { recentFiles: [], commands });
    await expect
      .element(page.getByRole('group', { name: 'Recent Files' }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('group', { name: 'Commands' }))
      .toBeInTheDocument();
  });

  it('shows key hints only for commands that supply a shortcut', async () => {
    render(CommandPalette, { commands });
    const merge = page.getByRole('option', { name: /Merge/ });
    await expect.element(merge).toHaveTextContent('Merge ⌘M');
    const keys = merge.element().querySelectorAll('.command-palette__key');
    expect(Array.from(keys, (key) => key.textContent)).toEqual(['⌘', 'M']);
    const comment = page.getByRole('option', { name: /Comment/ });
    await expect.element(comment).toBeInTheDocument();
    expect(comment.element().querySelector('kbd')).toBeNull();
  });

  it('renders a description beneath the title only for commands that have one', async () => {
    render(CommandPalette, {
      commands: [
        {
          id: 'merge',
          title: 'Merge',
          description: 'Merge into the base branch',
        },
        { id: 'comment', title: 'Comment' },
      ],
    });
    const merge = page.getByRole('option', { name: /Merge/ });
    await expect
      .element(merge)
      .toHaveTextContent('Merge Merge into the base branch');
    const body = merge.element().querySelector('.command-palette__body');
    expect(
      Array.from(body?.children ?? [], (el) => el.textContent?.trim()),
    ).toEqual(['Merge', 'Merge into the base branch']);
    const comment = page.getByRole('option', { name: /Comment/ });
    await expect.element(comment).toBeInTheDocument();
    expect(comment.element().textContent?.trim()).toBe('Comment');
    expect(
      comment.element().querySelector('.command-palette__body'),
    ).toBeNull();
    expect(
      comment.element().querySelector('.command-palette__description'),
    ).toBeNull();
  });

  it('shows only the footer hints it is given', async () => {
    render(CommandPalette, { commands, hints: ['close'] });
    await expect.element(page.getByText('Close')).toBeInTheDocument();
    await expect.element(page.getByText('Navigate')).not.toBeInTheDocument();
    await expect
      .element(page.getByText('Open', { exact: true }))
      .not.toBeInTheDocument();
  });

  it.each(['light', 'dark'])(
    'shows a visible focus ring on the search in %s',
    async (scheme) => {
      document.body.style.colorScheme = scheme;
      render(CommandPalette, { commands });
      const search = document.querySelector(
        '.command-palette__search',
      ) as HTMLElement;
      expect(getComputedStyle(search).outlineStyle).toBe('none');
      await userEvent.tab();
      expect(document.activeElement).toBe(page.getByRole('combobox').element());
      const style = getComputedStyle(search);
      expect(style.outlineStyle).toBe('solid');
      expect(Number.parseFloat(style.outlineWidth)).toBeGreaterThan(0);
      const panel = getComputedStyle(
        search.closest('.command-palette') as HTMLElement,
      );
      expect(style.outlineColor).not.toBe(panel.backgroundColor);
      expect(style.outlineColor).not.toBe('rgba(0, 0, 0, 0)');
      document.body.style.colorScheme = '';
    },
  );

  it('shows the empty message without results', async () => {
    render(CommandPalette, { emptyMessage: 'Nothing here' });
    await expect.element(page.getByText('Nothing here')).toBeInTheDocument();
    await expect
      .element(page.getByRole('combobox'))
      .toHaveAttribute('aria-expanded', 'false');
  });
});
