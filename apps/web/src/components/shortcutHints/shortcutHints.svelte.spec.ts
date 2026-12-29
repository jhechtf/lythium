import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import ShortcutHints from './shortcutHints.svelte';

const hints = [
  { keys: 'J / K', label: 'Navigate files' },
  { keys: '↑ / ↓', label: 'Move between lines' },
  { keys: '?', label: 'All shortcuts' },
];

describe('ShortcutHints', () => {
  it('lists each shortcut with its keys', async () => {
    await page.viewport(1280, 800);
    await render(ShortcutHints, { hints });
    const list = page.getByRole('list', { name: 'Keyboard shortcuts' });
    await expect.element(list).toBeVisible();
    expect(
      [...document.querySelectorAll('li')].map((li) => li.textContent?.trim()),
    ).toEqual([
      'J / K Navigate files',
      '↑ / ↓ Move between lines',
      '? All shortcuts',
    ]);
    expect(document.querySelectorAll('kbd')).toHaveLength(3);
    await expect.element(page.getByRole('status')).toHaveTextContent('');
  });

  it('reads out the focused file and line', async () => {
    await page.viewport(1280, 800);
    const screen = await render(ShortcutHints, {
      hints,
      focus: { path: 'src/server/admin.ts', line: null },
    });
    const status = page.getByRole('status');
    await expect.element(status).toHaveTextContent('Focus: admin.ts');
    await screen.rerender({ focus: { path: 'src/server/admin.ts', line: 19 } });
    await expect.element(status).toHaveTextContent('Focus: admin.ts · line 19');
    await expect
      .element(page.getByTitle('src/server/admin.ts'))
      .toBeInTheDocument();
  });
});
