import { expect, test } from '@playwright/test';

const platforms = [
  {
    name: 'macOS',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    label: '⌘K',
    keys: 'Meta+k',
  },
  {
    name: 'Windows',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    label: 'Ctrl+K',
    keys: 'Control+k',
  },
] as const;

for (const { name, userAgent, label, keys } of platforms) {
  test.describe(name, () => {
    test.use({ userAgent });

    test('server-renders and handles the palette shortcut', async ({
      page,
    }) => {
      const response = await page.goto('/login');
      expect(await response?.text()).toContain(label);

      const dialog = page.getByRole('dialog', { name: 'Command palette' });
      // Retried because the page may not have hydrated yet.
      await expect(async () => {
        await page.keyboard.press(keys);
        await expect(dialog).toBeVisible({ timeout: 500 });
      }).toPass();
      await expect(dialog.getByText(label, { exact: true })).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });
  });
}
