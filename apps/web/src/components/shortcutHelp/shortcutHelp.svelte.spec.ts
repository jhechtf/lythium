import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import ShortcutHelp from './shortcutHelp.svelte';

const shortcuts = [
  { keys: 'J', label: 'Next file' },
  { keys: 'Ctrl+K', label: 'Open the command palette' },
];

const dialog = () => document.querySelector('dialog') as HTMLDialogElement;

describe('ShortcutHelp', () => {
  it('lists every shortcut in a modal that Esc closes, handing focus back', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'Opener';
    document.body.append(opener);
    try {
      opener.focus();
      const screen = await render(ShortcutHelp, { shortcuts, open: false });
      expect(dialog().open).toBe(false);
      await screen.rerender({ open: true });
      await expect.poll(() => dialog().open).toBe(true);
      await expect
        .element(page.getByRole('dialog', { name: 'Keyboard shortcuts' }))
        .toBeVisible();
      await expect
        .element(page.getByText('Open the command palette'))
        .toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.poll(() => dialog().open).toBe(false);
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });

  it('closes from its close button', async () => {
    await render(ShortcutHelp, { shortcuts, open: true });
    await expect.poll(() => dialog().open).toBe(true);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect.poll(() => dialog().open).toBe(false);
  });
});
