import { GitMergeIcon } from 'lucide-svelte';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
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

  it('shows the empty message without results', async () => {
    render(CommandPalette, { emptyMessage: 'Nothing here' });
    await expect.element(page.getByText('Nothing here')).toBeInTheDocument();
    await expect
      .element(page.getByRole('combobox'))
      .toHaveAttribute('aria-expanded', 'false');
  });
});
