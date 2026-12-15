import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import AppHeader from './appHeader.svelte';

describe('AppHeader', () => {
  it('shows the GitHub name and avatar', async () => {
    render(AppHeader, {
      viewer: {
        name: 'The Octocat',
        login: 'octocat',
        avatarUrl: 'https://avatars.githubusercontent.com/u/1',
      },
    });
    await expect
      .element(page.getByText('Signed in as The Octocat'))
      .toBeVisible();
    expect(document.querySelector('img.avatar')?.getAttribute('src')).toBe(
      'https://avatars.githubusercontent.com/u/1',
    );
  });

  it('renders without an avatar or account', async () => {
    const r = await render(AppHeader, {
      viewer: { name: 'octocat', login: 'octocat', avatarUrl: null },
    });
    await expect.element(page.getByText('Signed in as octocat')).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
    r.unmount();
    render(AppHeader, { viewer: null });
    await expect.element(page.getByText('Signed in')).toBeVisible();
  });

  it('signs out with a POST to /logout', async () => {
    render(AppHeader, { viewer: null });
    const button = page.getByRole('button', { name: 'Sign out' });
    await expect.element(button).toBeVisible();
    const form = button.element().closest('form');
    expect(form?.getAttribute('method')).toBe('POST');
    expect(form?.getAttribute('action')).toBe('/logout');
  });
});
