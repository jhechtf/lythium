import { beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import Command from './command.svelte';
import { registerCommand } from './command.svelte.js';
import { isApplePlatform } from './openShortcut';

// The test browser's platform decides which modifier opens the palette.
const apple = isApplePlatform(navigator.platform);
const openKeys = apple ? '{Meta>}k{/Meta}' : '{Control>}k{/Control}';
const otherKeys = apple ? '{Control>}k{/Control}' : '{Meta>}k{/Meta}';
const label = apple ? '⌘K' : 'Ctrl+K';

const dialog = () => document.querySelector('dialog') as HTMLDialogElement;

describe('Command', () => {
  beforeAll(() => {
    registerCommand({
      command: 'test.described',
      title: 'Described command',
      description: 'Does a described thing',
      handler: () => {},
    });
  });

  it('opens on the platform shortcut with the search focused', async () => {
    render(Command);
    expect(dialog().open).toBe(false);
    await userEvent.keyboard(otherKeys);
    expect(dialog().open).toBe(false);
    await userEvent.keyboard(openKeys);
    await expect.poll(() => dialog().open).toBe(true);
    const input = page.getByRole('combobox', { name: 'Search' });
    await expect.element(input).toHaveFocus();
    expect(
      getComputedStyle(
        document.querySelector('.command-palette__search') as HTMLElement,
      ).outlineStyle,
    ).toBe('solid');
  });

  it('closes on Esc', async () => {
    render(Command, { show: true });
    await expect.poll(() => dialog().open).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => dialog().open).toBe(false);
    await userEvent.keyboard(openKeys);
    await expect.poll(() => dialog().open).toBe(true);
  });

  it('advertises only what the live palette supports', async () => {
    render(Command, { show: true });
    const input = page.getByRole('combobox', { name: 'Search' });
    await expect
      .element(input)
      .toHaveAttribute('placeholder', 'Search commands…');
    await expect
      .element(page.getByText(label, { exact: true }))
      .toBeInTheDocument();
    await expect.element(page.getByText('Close')).toBeInTheDocument();
    await expect.element(page.getByText('Navigate')).not.toBeInTheDocument();
    await expect
      .element(page.getByText('Open', { exact: true }))
      .not.toBeInTheDocument();
  });

  it('shows registered command descriptions', async () => {
    render(Command, { show: true });
    const option = page.getByRole('option', { name: /Described command/ });
    await expect
      .element(option)
      .toHaveTextContent('Described command Does a described thing');
    const plain = page.getByRole('option', { name: /Lookup File/ });
    await expect.element(plain).toBeInTheDocument();
    expect(plain.element().textContent?.trim()).toBe('Lookup File');
    expect(
      plain.element().querySelector('.command-palette__description'),
    ).toBeNull();
  });
});
