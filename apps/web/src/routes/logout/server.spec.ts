import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { POST } from './+server';

vi.mock('$app/env', () => ({ dev: false }));

describe('POST /logout', () => {
  it('clears the path-scoped session cookie and redirects to sign in', async () => {
    const cookies = { delete: vi.fn() };
    const setHeaders = vi.fn();
    let err: unknown;
    try {
      // biome-ignore lint/suspicious/noExplicitAny: partial request event
      await (POST as any)({ cookies, setHeaders });
    } catch (e) {
      err = e;
    }
    expect(isRedirect(err)).toBe(true);
    expect(err).toMatchObject({ status: 303, location: '/login' });
    expect(cookies.delete).toHaveBeenCalledWith('token', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
    });
    expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-store' });
  });
});
