import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app.ts';
import {
  contextPath,
  decodeText,
  MAX_CONTEXT_FILE_BYTES,
} from './pr-context.ts';
import { as, NEW_SHA, PR_URL, SHA } from './review-test-utils.ts';
import type { ContextFileResponse, ContextTreeResponse } from './types.ts';

type Content = unknown | { status: number };

interface Fake {
  headSha: string;
  /** `null` = the head repository is gone (a deleted fork). */
  headRepo: { owner: string; name: string } | null;
  prStatus?: number;
  /** Contents responses by `owner/repo:path`. */
  contents: Record<string, Content>;
}

const b64 = (s: string | Uint8Array) =>
  Buffer.from(typeof s === 'string' ? Buffer.from(s, 'utf8') : s).toString(
    'base64',
  );

const textFile = (path: string, text: string) => ({
  type: 'file',
  name: path.split('/').pop(),
  path,
  size: Buffer.byteLength(text),
  encoding: 'base64',
  content: b64(text),
});

function fakeGithub(overrides: Partial<Fake> = {}) {
  const gh: Fake = {
    headSha: SHA,
    headRepo: { owner: 'o', name: 'r' },
    contents: {},
    ...overrides,
  };
  const fetchMock = vi.fn(async (input: string, _init?: RequestInit) => {
    const url = new URL(input);
    const json = (v: unknown, status = 200) =>
      new Response(JSON.stringify(v), { status });
    if (url.pathname === '/repos/o/r/pulls/7') {
      if (gh.prStatus) return new Response('no', { status: gh.prStatus });
      return json({
        head: {
          sha: gh.headSha,
          ref: 'feature',
          repo: gh.headRepo && {
            name: gh.headRepo.name,
            owner: { login: gh.headRepo.owner },
          },
        },
      });
    }
    const m = url.pathname.match(
      /^\/repos\/([^/]+)\/([^/]+)\/contents\/?(.*)$/,
    );
    if (m) {
      const key = `${m[1]}/${m[2]}:${decodeURIComponent(m[3])}`;
      // Pinned to the head sha, never a branch.
      if (url.searchParams.get('ref') !== gh.headSha) {
        return new Response('wrong ref', { status: 500 });
      }
      const found = gh.contents[key];
      if (found === undefined) return new Response('nf', { status: 404 });
      const status = (found as { status?: number }).status;
      if (typeof status === 'number') return new Response('x', { status });
      return json(found);
    }
    return new Response('not stubbed', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { gh, fetchMock };
}

const query = (sha: string, path?: string) =>
  `sha=${sha}${path === undefined ? '' : `&path=${encodeURIComponent(path)}`}`;
const tree = (path?: string, sha = SHA, token = 'reviewer') =>
  app.request(`${PR_URL}/context/tree?${query(sha, path)}`, as(token));
const file = (path?: string, sha = SHA, token = 'reviewer') =>
  app.request(`${PR_URL}/context/file?${query(sha, path)}`, as(token));

const calledUrls = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map(([u]) => new URL(u as string));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('context tree', () => {
  it('lists the root of a same-repo head with the caller token', async () => {
    const { fetchMock } = fakeGithub({
      contents: {
        'o/r:': [
          { type: 'file', name: 'README.md', path: 'README.md', size: 10 },
          { type: 'dir', name: 'src', path: 'src', size: 0 },
          { type: 'symlink', name: 'link', path: 'link', size: 3 },
          { type: 'submodule', name: 'vendor', path: 'vendor', size: 0 },
          // Duplicates and entries outside the folder are dropped.
          { type: 'file', name: 'README.md', path: 'README.md', size: 10 },
          { type: 'file', name: 'x', path: 'elsewhere/x', size: 1 },
          { type: 'weird', name: 'w', path: 'w' },
        ],
      },
    });
    const res = await tree();
    expect(res.status).toBe(200);
    const body = (await res.json()) as ContextTreeResponse;
    expect(body).toEqual({
      headSha: SHA,
      path: '',
      truncated: false,
      entries: [
        { name: 'src', path: 'src', type: 'dir', size: null },
        { name: 'link', path: 'link', type: 'symlink', size: null },
        { name: 'README.md', path: 'README.md', type: 'file', size: 10 },
        { name: 'vendor', path: 'vendor', type: 'submodule', size: null },
      ],
    });
    for (const [, init] of fetchMock.mock.calls) {
      expect((init?.headers as Record<string, string>)?.Authorization).toBe(
        'Bearer reviewer',
      );
    }
  });

  it('reads a fork head from the fork, pinned to the head sha', async () => {
    const { fetchMock } = fakeGithub({
      headRepo: { owner: 'forker', name: 'r-fork' },
      contents: {
        'forker/r-fork:src/lib': [
          { type: 'file', name: 'a.ts', path: 'src/lib/a.ts', size: 4 },
        ],
      },
    });
    const res = await tree('src/lib');
    expect(res.status).toBe(200);
    expect(((await res.json()) as ContextTreeResponse).entries).toEqual([
      { name: 'a.ts', path: 'src/lib/a.ts', type: 'file', size: 4 },
    ]);
    const contents = calledUrls(fetchMock).filter((u) =>
      u.pathname.includes('/contents'),
    );
    expect(contents.map((u) => `${u.pathname}${u.search}`)).toEqual([
      `/repos/forker/r-fork/contents/src/lib?ref=${SHA}`,
    ]);
  });

  it('answers 409 stale_head when the PR moved past the shown head', async () => {
    const { fetchMock } = fakeGithub({ headSha: NEW_SHA });
    const res = await tree('src', SHA);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: 'stale_head',
      headSha: NEW_SHA,
    });
    expect(
      calledUrls(fetchMock).some((u) => u.pathname.includes('/contents')),
    ).toBe(false);
  });

  it('says a missing folder is not found and a file is not a folder', async () => {
    fakeGithub({ contents: { 'o/r:a.ts': textFile('a.ts', 'x') } });
    const missing = await tree('nope');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: 'not_found' });
    const notFolder = await tree('a.ts');
    expect(notFolder.status).toBe(400);
    expect(await notFolder.json()).toMatchObject({ code: 'not_a_folder' });
  });

  it('flags a listing GitHub may have cut off', async () => {
    const entries = Array.from({ length: 1000 }, (_, i) => ({
      type: 'file',
      name: `f${i}`,
      path: `big/f${i}`,
      size: 1,
    }));
    fakeGithub({ contents: { 'o/r:big': entries } });
    const body = (await (await tree('big')).json()) as ContextTreeResponse;
    expect(body.truncated).toBe(true);
    expect(body.entries).toHaveLength(1000);
  });
});

describe('context file', () => {
  it('returns text from the head, encoding each path segment', async () => {
    const { fetchMock } = fakeGithub({
      contents: {
        'o/r:src/a b#?.ts': textFile(
          'src/a b#?.ts',
          '<script>alert(1)</script>\n',
        ),
      },
    });
    const res = await file('src/a b#?.ts');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      headSha: SHA,
      path: 'src/a b#?.ts',
      kind: 'text',
      content: '<script>alert(1)</script>\n',
      size: 26,
    });
    expect(
      calledUrls(fetchMock).find((u) => u.pathname.includes('/contents'))
        ?.pathname,
    ).toBe('/repos/o/r/contents/src/a%20b%23%3F.ts');
  });

  it.each([
    [
      'binary',
      {
        ...textFile('b.bin', 'x'),
        content: b64(new Uint8Array([0x89, 0, 1])),
        size: 3,
      },
    ],
    [
      'binary',
      {
        ...textFile('b.bin', 'x'),
        content: b64(new Uint8Array([0xff, 0xfe, 0x41])),
        size: 3,
      },
    ],
    [
      'too_large',
      { ...textFile('b.bin', 'x'), size: MAX_CONTEXT_FILE_BYTES + 1 },
    ],
    [
      'too_large',
      { ...textFile('b.bin', 'x'), encoding: 'none', content: '', size: 1000 },
    ],
    ['symlink', { type: 'symlink', name: 'b.bin', path: 'b.bin', target: 'x' }],
    // GitHub followed the link and answered with the target file.
    ['symlink', textFile('elsewhere/target.ts', 'secret')],
    ['submodule', { type: 'submodule', name: 'b.bin', path: 'b.bin' }],
    ['directory', [{ type: 'file', name: 'c', path: 'b.bin/c' }]],
  ])('marks %s content as unsupported', async (reason, content) => {
    fakeGithub({ contents: { 'o/r:b.bin': content } });
    const res = await file('b.bin');
    expect(res.status).toBe(200);
    const body = (await res.json()) as ContextFileResponse;
    expect(body).toMatchObject({ kind: 'unsupported', reason, path: 'b.bin' });
    expect(body).not.toHaveProperty('content');
  });

  it('answers 409 stale_head before reading the file', async () => {
    const { fetchMock } = fakeGithub({ headSha: NEW_SHA });
    const res = await file('a.ts', SHA);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'stale_head' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says when the fork the PR came from is gone', async () => {
    fakeGithub({ headRepo: null });
    const res = await file('a.ts');
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'head_unavailable' });
  });
});

describe('context access and input', () => {
  it.each([
    [401, 401],
    [403, 403],
    [404, 404],
  ])('maps a PR lookup %i to %i without reading contents', async (gh, ours) => {
    const { fetchMock } = fakeGithub({ prStatus: gh });
    const res = await file('a.ts');
    expect(res.status).toBe(ours);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('passes on a fork the caller may not read', async () => {
    fakeGithub({
      headRepo: { owner: 'forker', name: 'private-fork' },
      contents: { 'forker/private-fork:a.ts': { status: 403 } },
    });
    const res = await file('a.ts');
    expect(res.status).toBe(403);
    // A fork the token can't see at all is a 404 from GitHub.
    const hidden = await tree('secret');
    expect(hidden.status).toBe(404);
  });

  it('needs a token', async () => {
    const { fetchMock } = fakeGithub();
    const res = await app.request(`${PR_URL}/context/tree?sha=${SHA}`);
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an unknown source', async () => {
    fakeGithub();
    const res = await app.request(
      `/repos/gitlab/o/r/pr/7/context/tree?sha=${SHA}`,
      as('reviewer'),
    );
    expect(res.status).toBe(400);
  });

  it.each([undefined, '', 'main', 'abc', 'g'.repeat(40)])(
    'rejects sha %j without calling GitHub',
    async (sha) => {
      const { fetchMock } = fakeGithub();
      const url =
        sha === undefined
          ? `${PR_URL}/context/file?path=a.ts`
          : `${PR_URL}/context/file?sha=${sha}&path=a.ts`;
      const res = await app.request(url, as('reviewer'));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'invalid_sha' });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    '../secret',
    'a/../../b',
    './a',
    '/a',
    'a/',
    'a//b',
    'a\nb',
    'x'.repeat(5000),
  ])('rejects path %j without calling GitHub', async (path) => {
    const { fetchMock } = fakeGithub();
    const res = await file(path);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'invalid_path' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('needs a path for a file but not for a folder', async () => {
    fakeGithub({ contents: { 'o/r:': [] } });
    expect((await file()).status).toBe(400);
    expect((await file('')).status).toBe(400);
    expect((await tree('')).status).toBe(200);
  });
});

describe('helpers', () => {
  it('keeps real paths and refuses dot segments', () => {
    expect(contextPath('src/a.ts', false)).toBe('src/a.ts');
    expect(contextPath('.github/workflows', false)).toBe('.github/workflows');
    expect(contextPath('src/..', false)).toBeNull();
    expect(contextPath(undefined, true)).toBe('');
  });

  it('decodes UTF-8 text and refuses binary', () => {
    expect(decodeText(new TextEncoder().encode('héllo'))).toBe('héllo');
    expect(decodeText(new Uint8Array([0x68, 0]))).toBeNull();
  });
});
