import { expect, test } from '@playwright/test';

// The build lowers light-dark() to --lightningcss-* vars set where `color-scheme`
// is declared; tokens on :root break if that isn't :root (LYT-121).
const cardToken = {
  light: 'rgb(255, 255, 255)',
  dark: 'rgb(26, 29, 36)',
} as const;

for (const scheme of ['light', 'dark'] as const) {
  test(`theme tokens resolve in the built CSS (${scheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/login');

    const { cardBg, empty } = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--color-card-token)';
      document.body.append(probe);
      const cardBg = getComputedStyle(probe).backgroundColor;
      probe.remove();

      const names = new Set<string>();
      for (const sheet of document.styleSheets) {
        for (const m of [...sheet.cssRules]
          .map((r) => r.cssText)
          .join('\n')
          .matchAll(/(--color-[\w-]+-token)\s*:/g)) {
          names.add(m[1]);
        }
      }
      const root = getComputedStyle(document.documentElement);
      const empty = [...names].filter(
        (n) => root.getPropertyValue(n).trim() === '',
      );
      return { cardBg, empty };
    });

    expect(cardBg).toBe(cardToken[scheme]);
    expect(empty).toEqual([]);
  });
}
