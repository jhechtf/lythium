import { isHttpError, isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './+server';

const env = vi.hoisted(() => ({ origins: '' }));

vi.mock('$app/env/private', () => ({
  GITHUB_APP_CLIENT_ID: 'client-id',
  get GITHUB_OAUTH_ORIGINS() {
    return env.origins;
  },
}));

const STAGING = 'https://staging.lythium.tools/auth/github/callback';
const WORKERS_DEV =
  'https://lythium-web-staging.jhechtf.workers.dev/auth/github/callback';

function login(url: string) {
  const cookies = { set: vi.fn() };
  try {
    // biome-ignore lint/suspicious/noExplicitAny: partial request event
    GET({ url: new URL(url), cookies } as any);
  } catch (e) {
    return { thrown: e, cookies };
  }
  throw new Error('expected GET to throw');
}

beforeEach(() => {
  env.origins = '';
});

it('redirects to GitHub (SvelteKit blocks external redirects by default)', () => {
  const { thrown } = login('http://web.test/auth/github/login');
  if (!isRedirect(thrown)) throw thrown;
  expect(thrown.location).toMatch(
    /^https:\/\/github\.com\/login\/oauth\/authorize\?client_id=client-id&state=/,
  );
});

it('sends no redirect_uri when callback URLs are not configured', () => {
  const { thrown } = login('http://localhost:5173/auth/github/login');
  if (!isRedirect(thrown)) throw thrown;
  expect(new URL(thrown.location).searchParams.has('redirect_uri')).toBe(false);
});

describe('with staging callback URLs', () => {
  beforeEach(() => {
    env.origins =
      'https://staging.lythium.tools,https://lythium-web-staging.jhechtf.workers.dev';
  });

  it.each([
    ['https://staging.lythium.tools', STAGING],
    ['https://lythium-web-staging.jhechtf.workers.dev', WORKERS_DEV],
  ])('on %s sends redirect_uri %s', (origin, expected) => {
    const { thrown, cookies } = login(
      `${origin}/auth/github/login?redirectTo=/pr/a/b/1`,
    );
    if (!isRedirect(thrown)) throw thrown;
    const url = new URL(thrown.location);
    expect(url.searchParams.get('redirect_uri')).toBe(expected);
    expect(url.searchParams.get('state')).toBe(cookies.set.mock.calls[0][1]);
    expect(cookies.set.mock.calls.map((c) => c[0])).toEqual([
      'oauth_state',
      'oauth_return',
    ]);
    expect(cookies.set.mock.calls[1][1]).toBe('/pr/a/b/1');
  });

  it.each([
    'https://evil.example',
    'http://staging.lythium.tools',
    'https://staging.lythium.tools:8443',
    'https://lythium-web-staging.other.workers.dev',
  ])('refuses %s before setting any cookie', (origin) => {
    const { thrown, cookies } = login(`${origin}/auth/github/login`);
    expect(isHttpError(thrown, 403)).toBe(true);
    expect(cookies.set).not.toHaveBeenCalled();
  });
});
