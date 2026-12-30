import { expect, test } from '@playwright/test';

const platforms = [
  {
    name: 'macOS',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    keys: 'Meta+k',
    modifier: 'metaKey',
  },
  {
    name: 'Windows',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    keys: 'Control+k',
    modifier: 'ctrlKey',
  },
] as const;

// The palette belongs to the review page (LYT-129); signed out, no page owns
// it, so the shortcut is left to the browser.
for (const { name, userAgent, keys, modifier } of platforms) {
  test.describe(name, () => {
    test.use({ userAgent });

    test('the sign-in page leaves the palette shortcut alone', async ({
      page,
    }) => {
      await page.goto('/login');
      // Give the app time to hydrate, so a registered shortcut would be live.
      await page.waitForLoadState('networkidle');
      const dialog = page.getByRole('dialog', { name: 'Command palette' });
      await expect(dialog).toHaveCount(0);

      await page.keyboard.press(keys);
      await expect(dialog).toHaveCount(0);

      const prevented = await page.evaluate((modifier) => {
        const event = new KeyboardEvent('keydown', {
          key: 'k',
          code: 'KeyK',
          [modifier]: true,
          bubbles: true,
          cancelable: true,
        });
        document.body.dispatchEvent(event);
        return event.defaultPrevented;
      }, modifier);
      expect(prevented).toBe(false);
      await expect(dialog).toHaveCount(0);
    });
  });
}
