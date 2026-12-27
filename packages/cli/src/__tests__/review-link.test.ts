import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_REVIEW_ORIGIN,
  isCI,
  landingPR,
  MAX_STACK_PRS,
  openBrowser,
  openerCommand,
  reviewOrigin,
  reviewUrl,
  type Spawn,
  shouldOpen,
} from '../review-link.ts';

describe('reviewOrigin', () => {
  it('defaults to the local web app', () => {
    expect(reviewOrigin({})).toEqual({
      ok: true,
      origin: DEFAULT_REVIEW_ORIGIN,
    });
    expect(reviewOrigin({ LY_REVIEW_URL: '  ' })).toEqual({
      ok: true,
      origin: DEFAULT_REVIEW_ORIGIN,
    });
  });

  it('takes an http(s) origin from LY_REVIEW_URL', () => {
    expect(
      reviewOrigin({ LY_REVIEW_URL: 'https://staging.lythium.tools' }),
    ).toEqual({ ok: true, origin: 'https://staging.lythium.tools' });
    expect(reviewOrigin({ LY_REVIEW_URL: 'http://localhost:4000/' })).toEqual({
      ok: true,
      origin: 'http://localhost:4000',
    });
  });

  it('refuses anything but a bare http(s) origin', () => {
    for (const value of [
      'staging.lythium.tools',
      'ftp://example.com',
      'javascript:alert(1)',
      'https://user:pass@example.com',
      'https://example.com/app',
      'https://example.com/?token=x',
      'https://example.com/#x',
    ]) {
      expect(reviewOrigin({ LY_REVIEW_URL: value }), value).toEqual({
        ok: false,
      });
    }
  });
});

describe('landingPR', () => {
  it('lands on the bottom PR of a new stack', () => {
    expect(
      landingPR([
        { number: 10, created: true },
        { number: 11, created: true },
      ]),
    ).toEqual({ number: 10, created: true });
  });

  it('lands on the first PR added to an existing stack', () => {
    expect(
      landingPR([
        { number: 10, created: false },
        { number: 11, created: false },
        { number: 12, created: true },
        { number: 13, created: true },
      ]),
    ).toEqual({ number: 12, created: true });
  });

  it('lands on the bottom PR when nothing was created', () => {
    expect(
      landingPR([
        { number: 10, created: false },
        { number: 11, created: false },
      ]),
    ).toEqual({ number: 10, created: false });
    expect(landingPR([])).toBeNull();
  });
});

describe('reviewUrl', () => {
  const base = { origin: 'http://localhost:5173', owner: 'acme', repo: 'demo' };

  it('links one PR without a stack', () => {
    expect(reviewUrl({ ...base, landing: 7, stack: [7] })).toBe(
      'http://localhost:5173/pr/acme/demo/7',
    );
  });

  it('lists every submitted PR bottom to top', () => {
    expect(reviewUrl({ ...base, landing: 12, stack: [10, 11, 12] })).toBe(
      'http://localhost:5173/pr/acme/demo/12?stack=10,11,12',
    );
  });

  it('keeps a stack over the web limit to the PRs from the landing one up', () => {
    const stack = Array.from({ length: MAX_STACK_PRS + 10 }, (_, i) => i + 1);
    const linked = (landing: number) =>
      new URL(reviewUrl({ ...base, landing, stack })).searchParams
        .get('stack')
        ?.split(',')
        .map(Number);
    expect(linked(1)).toEqual(stack.slice(0, MAX_STACK_PRS));
    expect(linked(5)).toEqual(stack.slice(4, 4 + MAX_STACK_PRS));
    // Near the top: still a full list, with the landing PR in it.
    expect(linked(60)).toEqual(stack.slice(10));
  });

  it('encodes owner and repo', () => {
    expect(
      reviewUrl({ ...base, owner: 'a b', repo: 'c/d', landing: 1, stack: [] }),
    ).toBe('http://localhost:5173/pr/a%20b/c%2Fd/1');
  });
});

describe('shouldOpen', () => {
  const yes = { created: true, open: true, env: {}, interactive: true };

  it('opens when a PR was created in an interactive terminal', () => {
    expect(shouldOpen(yes)).toBe(true);
  });

  it('does not open after an update-only submit', () => {
    expect(shouldOpen({ ...yes, created: false })).toBe(false);
  });

  it('does not open with --no-open', () => {
    expect(shouldOpen({ ...yes, open: false })).toBe(false);
  });

  it('does not open in a non-interactive shell', () => {
    expect(shouldOpen({ ...yes, interactive: false })).toBe(false);
  });

  it('does not open in CI', () => {
    expect(shouldOpen({ ...yes, env: { CI: 'true' } })).toBe(false);
    expect(shouldOpen({ ...yes, env: { CI: '1' } })).toBe(false);
    expect(shouldOpen({ ...yes, env: { CI: 'false' } })).toBe(true);
  });

  it('reads CI like CI providers set it', () => {
    expect(isCI({})).toBe(false);
    expect(isCI({ CI: '' })).toBe(false);
    expect(isCI({ CI: '0' })).toBe(false);
    expect(isCI({ CI: 'FALSE' })).toBe(false);
    expect(isCI({ CI: 'true' })).toBe(true);
    expect(isCI({ CI: 'woodpecker' })).toBe(true);
  });
});

describe('openBrowser', () => {
  const url = 'http://localhost:5173/pr/acme/demo/1?stack=1,2';

  function fakeSpawn(event: 'spawn' | 'error' | 'throw') {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    const spawn = vi.fn(() => {
      if (event === 'throw') throw new Error('EACCES');
      queueMicrotask(() =>
        event === 'spawn'
          ? child.emit('spawn')
          : child.emit('error', new Error('spawn xdg-open ENOENT')),
      );
      return child;
    });
    return { spawn: spawn as unknown as Spawn, calls: spawn.mock.calls, child };
  }

  it('runs the platform opener without a shell, the URL as one argument', async () => {
    const { spawn, calls, child } = fakeSpawn('spawn');
    expect(await openBrowser(url, 'linux', spawn)).toBeNull();
    expect(calls).toEqual([
      ['xdg-open', [url], { detached: true, stdio: 'ignore', shell: false }],
    ]);
    expect(child.unref).toHaveBeenCalled();
  });

  it('picks the opener per platform', () => {
    expect(openerCommand('darwin', url)).toEqual({
      command: 'open',
      args: [url],
    });
    expect(openerCommand('win32', url)).toEqual({
      command: 'rundll32',
      args: ['url.dll,FileProtocolHandler', url],
    });
    expect(openerCommand('linux', url)).toEqual({
      command: 'xdg-open',
      args: [url],
    });
  });

  it('reports a missing opener instead of throwing', async () => {
    expect(await openBrowser(url, 'linux', fakeSpawn('error').spawn)).toBe(
      'spawn xdg-open ENOENT',
    );
    expect(await openBrowser(url, 'linux', fakeSpawn('throw').spawn)).toBe(
      'EACCES',
    );
  });

  it('never launches anything but a web URL', async () => {
    const { spawn, calls } = fakeSpawn('spawn');
    expect(await openBrowser('file:///etc/passwd', 'linux', spawn)).toBe(
      'not a web URL',
    );
    expect(calls).toEqual([]);
  });
});
