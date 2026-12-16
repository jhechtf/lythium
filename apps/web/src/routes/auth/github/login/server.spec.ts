import { isRedirect } from '@sveltejs/kit';
import { expect, it, vi } from 'vitest';
import { GET } from './+server';

vi.mock('$app/env/private', () => ({ GITHUB_APP_CLIENT_ID: 'client-id' }));

it('redirects to GitHub (SvelteKit blocks external redirects by default)', () => {
  const cookies = { set: vi.fn() };
  let thrown: unknown;
  try {
    // biome-ignore lint/suspicious/noExplicitAny: partial request event
    GET({ url: new URL('http://web.test/auth/github/login'), cookies } as any);
  } catch (e) {
    thrown = e;
  }
  if (!isRedirect(thrown)) throw thrown;
  expect(thrown.location).toMatch(
    /^https:\/\/github\.com\/login\/oauth\/authorize\?client_id=client-id&state=/,
  );
});
