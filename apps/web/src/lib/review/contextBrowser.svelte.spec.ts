import type { ContextEntry } from '@lythium/api/types';
import { describe, expect, it, vi } from 'vitest';
import type { ContextApi } from './contextApi.ts';
import { ContextBrowser } from './contextBrowser.svelte.ts';

const SHA = 'A'.repeat(40);

function api(overrides: Partial<ContextApi> = {}): ContextApi {
  return {
    tree: vi.fn(async (_sha: string, path: string) => ({
      ok: true as const,
      data: {
        headSha: SHA.toLowerCase(),
        path,
        entries: [] as ContextEntry[],
        truncated: false,
      },
    })),
    file: vi.fn(async (_sha: string, path: string) => ({
      ok: true as const,
      data: {
        headSha: SHA.toLowerCase(),
        path,
        kind: 'text' as const,
        content: path,
        size: path.length,
      },
    })),
    ...overrides,
  };
}

describe('ContextBrowser', () => {
  it('lists a folder once and compares heads case-insensitively', async () => {
    const a = api();
    const b = new ContextBrowser(a, SHA);
    await b.loadFolder('src');
    await b.loadFolder('src');
    expect(a.tree).toHaveBeenCalledExactlyOnceWith(SHA.toLowerCase(), 'src');
    expect(b.folders.get('src')?.state).toBe('ready');
  });

  it('drops answers that arrive after dispose', async () => {
    let finish = () => {};
    const a = api({
      file: vi.fn(
        (_sha: string, path: string) =>
          new Promise((resolve) => {
            finish = () =>
              resolve({
                ok: true,
                data: {
                  headSha: SHA.toLowerCase(),
                  path,
                  kind: 'text',
                  content: 'x',
                  size: 1,
                },
              });
          }),
      ) as ContextApi['file'],
    });
    const b = new ContextBrowser(a, SHA);
    const done = b.openFile({ path: 'a.ts', type: 'file' });
    b.dispose();
    finish();
    await done;
    expect(b.open?.load.state).toBe('loading');
  });

  it('rejects a file answer for another path', async () => {
    const a = api({
      file: vi.fn(async () => ({
        ok: true as const,
        data: {
          headSha: SHA.toLowerCase(),
          path: 'other.ts',
          kind: 'text' as const,
          content: 'x',
          size: 1,
        },
      })),
    });
    const b = new ContextBrowser(a, SHA);
    await b.openFile({ path: 'a.ts', type: 'file' });
    expect(b.open?.load.state).toBe('error');
  });
});
