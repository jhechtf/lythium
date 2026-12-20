import { describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import ErrorPage from './+error.svelte';

const state = vi.hoisted(() => ({
  page: {
    status: 404,
    error: { message: 'Pull request not found' } as { message: string } | null,
    url: new URL('http://web.test/pr/acme/web/7?file=a.ts'),
  },
}));

vi.mock('$app/state', () => state);

describe('review error page', () => {
  it('gives neutral guidance for a 404 and links back to the same PR', async () => {
    state.page.status = 404;
    await render(ErrorPage);
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('Pull request not found');
    await expect
      .element(page.getByText(/check that the url is correct/i))
      .toBeVisible();
    await expect
      .element(page.getByText(/if this repository uses lythium/i))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'Try again' }))
      .toHaveAttribute('href', '/pr/acme/web/7?file=a.ts');
  });

  it('shows other errors as before, without the guidance', async () => {
    state.page.status = 403;
    state.page.error = {
      message: 'GitHub denied access to this pull request.',
    };
    await render(ErrorPage);
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('403');
    await expect
      .element(page.getByText('GitHub denied access to this pull request.'))
      .toBeVisible();
    expect(document.body.textContent).not.toMatch(/GitHub App/);
  });
});
