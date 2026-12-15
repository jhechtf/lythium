import { describe, expect, it } from 'vitest';
import { load } from './+page.server';

const run = (search: string) =>
  // biome-ignore lint/suspicious/noExplicitAny: partial load event
  (load as any)({ url: new URL(`http://web.test/login${search}`) });
describe('sign-in page load', () => {
  it('passes a local return path, query included, to the OAuth start route', () => {
    const back = '/pr/a/b/1?file=x';
    expect(run(`?redirectTo=${encodeURIComponent(back)}`)).toEqual({
      signInHref: `/auth/github/login?redirectTo=${encodeURIComponent(back)}`,
      expired: false,
    });
  });

  it.each([
    'https://evil.com',
    '//evil.com',
    '/login',
    '/auth/github/callback',
  ])('falls back to the inbox for %s', (target) => {
    expect(run(`?redirectTo=${encodeURIComponent(target)}`).signInHref).toBe(
      '/auth/github/login?redirectTo=%2F',
    );
  });

  it('flags an expired session', () => {
    expect(run('?reason=expired').expired).toBe(true);
  });
});
