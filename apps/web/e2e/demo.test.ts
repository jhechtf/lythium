import { expect, test } from '@playwright/test';

test('signed-out inbox visits go to sign in, keeping the return path', async ({
  page,
}) => {
  const res = await page.request.get('/?status=open', { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(res.headers().location).toBe('/login?redirectTo=%2F%3Fstatus%3Dopen');
  expect(res.headers()['cache-control']).toBe('private, no-store');
});

test('signed-out review visits go to sign in, keeping the query', async ({
  page,
}) => {
  const res = await page.request.get('/pr/acme/web/7?file=a.ts', {
    maxRedirects: 0,
  });
  expect(res.status()).toBe(303);
  expect(res.headers().location).toBe(
    '/login?redirectTo=%2Fpr%2Facme%2Fweb%2F7%3Ffile%3Da.ts',
  );
});

test('the sign-in page starts GitHub OAuth for the requested page', async ({
  page,
}) => {
  await page.goto('/pr/acme/web/7?file=a.ts');
  await expect(page).toHaveURL(
    '/login?redirectTo=%2Fpr%2Facme%2Fweb%2F7%3Ffile%3Da.ts',
  );
  await expect(page.getByText('Review Inbox')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Login with GitHub' }),
  ).toHaveAttribute(
    'href',
    '/auth/github/login?redirectTo=%2Fpr%2Facme%2Fweb%2F7%3Ffile%3Da.ts',
  );
});

test('logout clears the session cookie and returns to sign in', async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ name: 'token', value: 'fake', url: baseURL as string }]);
  const res = await page.request.post('/logout', {
    maxRedirects: 0,
    headers: { origin: baseURL as string },
    form: {},
  });
  expect(res.status()).toBe(303);
  expect(res.headers().location).toBe('/login');
  const cleared = res.headers()['set-cookie'];
  expect(cleared).toMatch(/^token=;/);
  expect(cleared).toContain('Max-Age=0');
  expect(cleared).toContain('Path=/;');
});
