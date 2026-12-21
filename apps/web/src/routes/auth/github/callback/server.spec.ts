import { isHttpError, isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './+server';

const env = vi.hoisted(() => ({ origins: '' }));

vi.mock('$app/env/private', () => ({
  GITHUB_APP_CLIENT_ID: 'cid',
  GITHUB_APP_CLIENT_SECRET: 'super-secret',
  get GITHUB_OAUTH_ORIGINS() {
    return env.origins;
  },
}));

const STAGING = 'https://staging.lythium.tools/auth/github/callback';
const WORKERS_DEV =
  'https://lythium-web-staging.jhechtf.workers.dev/auth/github/callback';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const githubOk = () =>
  vi
    .fn()
    .mockResolvedValueOnce(json({ access_token: 'gho_tok' }))
    .mockResolvedValueOnce(json({ login: 'jim' }));

async function callback(
  url: string,
  fetch: ReturnType<typeof vi.fn>,
  cookieValues: Record<string, string> = {
    oauth_state: 'abc',
    oauth_return: '/pr/a/b/1',
  },
) {
  const cookies = {
    get: vi.fn((name: string) => cookieValues[name]),
    delete: vi.fn(),
    set: vi.fn(),
  };
  try {
    // biome-ignore lint/suspicious/noExplicitAny: partial request event
    await GET({ url: new URL(url), cookies, fetch } as any);
  } catch (e) {
    return { thrown: e, cookies };
  }
  throw new Error('expected GET to throw');
}

const exchangeBody = (fetch: ReturnType<typeof vi.fn>) =>
  JSON.parse(fetch.mock.calls[0][1].body);

beforeEach(() => {
  env.origins = '';
});

it('exchanges without redirect_uri when callback URLs are not configured', async () => {
  const f = githubOk();
  const { thrown, cookies } = await callback(
    'http://localhost:5173/auth/github/callback?code=c&state=abc',
    f,
  );
  if (!isRedirect(thrown)) throw thrown;
  expect(thrown.location).toBe('/pr/a/b/1');
  expect(exchangeBody(f)).toEqual({
    client_id: 'cid',
    client_secret: 'super-secret',
    code: 'c',
  });
  expect(cookies.set).toHaveBeenCalledWith(
    'token',
    'gho_tok',
    expect.anything(),
  );
});

describe('with staging callback URLs', () => {
  beforeEach(() => {
    env.origins =
      'https://staging.lythium.tools,https://lythium-web-staging.jhechtf.workers.dev';
  });

  it.each([
    ['https://staging.lythium.tools', STAGING],
    ['https://lythium-web-staging.jhechtf.workers.dev', WORKERS_DEV],
  ])('on %s exchanges with redirect_uri %s', async (origin, expected) => {
    const f = githubOk();
    const { thrown, cookies } = await callback(
      `${origin}/auth/github/callback?code=c&state=abc`,
      f,
    );
    if (!isRedirect(thrown)) throw thrown;
    expect(thrown.location).toBe('/pr/a/b/1');
    expect(exchangeBody(f)).toEqual({
      client_id: 'cid',
      client_secret: 'super-secret',
      code: 'c',
      redirect_uri: expected,
    });
    expect(cookies.delete).toHaveBeenCalledWith('oauth_state', { path: '/' });
    expect(cookies.delete).toHaveBeenCalledWith('oauth_return', { path: '/' });
  });

  it('refuses an unknown origin without exchanging the code', async () => {
    const f = githubOk();
    const { thrown, cookies } = await callback(
      'https://evil.example/auth/github/callback?code=c&state=abc',
      f,
    );
    expect(isHttpError(thrown, 403)).toBe(true);
    expect(f).not.toHaveBeenCalled();
    expect(cookies.set).not.toHaveBeenCalled();
    expect(cookies.delete).toHaveBeenCalledWith('oauth_state', { path: '/' });
  });

  it('still rejects a mismatched or missing state cookie', async () => {
    const f = githubOk();
    const mismatch = await callback(
      'https://staging.lythium.tools/auth/github/callback?code=c&state=nope',
      f,
    );
    const noCookie = await callback(
      'https://staging.lythium.tools/auth/github/callback?code=c&state=abc',
      f,
      {},
    );
    for (const { thrown, cookies } of [mismatch, noCookie]) {
      expect(isHttpError(thrown, 400)).toBe(true);
      expect(cookies.set).not.toHaveBeenCalled();
    }
    expect(f).not.toHaveBeenCalled();
  });
});
