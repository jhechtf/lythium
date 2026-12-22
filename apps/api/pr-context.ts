import { Hono } from 'hono';
import {
  type FetchResult,
  githubFetch,
  isGithubName,
  upstreamError,
} from './github.ts';
import { bearerToken, repoParams, unsupportedSource } from './route-params.ts';
import type {
  ContextEntry,
  ContextErrorCode,
  ContextFileResponse,
  ContextTreeResponse,
  ContextUnsupportedReason,
} from './types.ts';

/**
 * Unchanged files for review context (LYT-119): list a folder or read one
 * file at the PR's head, so a reviewer can look up code the diff refers to.
 * Read-only and caller token only; no database, nothing is stored.
 *
 * The repository and commit come from GitHub, never the request: the PR is
 * read with the caller's token and its `head.repo` (a fork for fork PRs) and
 * `head.sha` are used. The request's `sha` is the head the page shows; when
 * the PR has moved on, the answer is 409 `stale_head`, so a reviewer never
 * sees context from another commit than the diff. Reads are pinned to that
 * sha, never to the branch.
 */

/** Largest file returned as text; bigger files are `too_large`. */
export const MAX_CONTEXT_FILE_BYTES = 512 * 1024;
/** GitHub's contents API lists at most 1000 entries per folder. */
export const MAX_CONTEXT_ENTRIES = 1000;
const MAX_PATH_LENGTH = 4096;
const SHA_RE = /^[0-9a-f]{40}$/i;
// Control characters have no place in a path a reviewer clicks.
// biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

/**
 * A repository path from the query, or null when it isn't one: no empty,
 * `.` or `..` segments (fetch would resolve them and reach another GitHub
 * endpoint), no leading or trailing `/`, no control characters. An empty
 * path is the repository root, allowed only for folders.
 */
export function contextPath(
  raw: string | undefined,
  allowRoot: boolean,
): string | null {
  if (raw === undefined || raw === '') return allowRoot ? '' : null;
  if (raw.length > MAX_PATH_LENGTH || CONTROL_RE.test(raw)) return null;
  const parts = raw.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  return raw;
}

/** Each segment encoded on its own, so `/` stays a separator and nothing else. */
export const encodePath = (path: string) =>
  path.split('/').map(encodeURIComponent).join('/');

interface GithubPRHead {
  head?: {
    sha?: unknown;
    repo?: { name?: unknown; owner?: { login?: unknown } | null } | null;
  };
}

interface PRHead {
  owner: string;
  repo: string;
  sha: string;
}

type HeadLookup =
  | { ok: true; head: PRHead }
  | { ok: false; result: FetchResult }
  | { ok: false; unavailable: true };

/** The PR's head repository and commit, read from GitHub with the caller's token. */
async function resolveHead(
  token: string,
  base: string,
  prNumber: string,
): Promise<HeadLookup> {
  const result = await githubFetch(`${base}/pulls/${prNumber}`, token);
  if (!result.ok) return { ok: false, result };
  const head = (result.data as GithubPRHead | null)?.head;
  const sha = head?.sha;
  if (typeof sha !== 'string' || !SHA_RE.test(sha)) {
    return { ok: false, result: { ...result, ok: false, status: 502 } };
  }
  // A deleted fork leaves the PR with no head repository.
  const owner = head?.repo?.owner?.login;
  const repo = head?.repo?.name;
  if (
    typeof owner !== 'string' ||
    typeof repo !== 'string' ||
    !isGithubName(owner) ||
    !isGithubName(repo)
  ) {
    return { ok: false, unavailable: true };
  }
  return { ok: true, head: { owner, repo, sha: sha.toLowerCase() } };
}

type Ctx = Parameters<typeof upstreamError>[0];

const fail = (
  c: Ctx,
  status: 400 | 404 | 409,
  code: ContextErrorCode,
  error: string,
  extra: Record<string, string> = {},
) => c.json({ error, code, ...extra }, status);

/** Checks shared by both routes, then the head lookup and the sha check. */
async function contextRequest(c: Ctx, allowRoot: boolean) {
  const badSource = unsupportedSource(c, c.req.param('source') ?? '');
  if (badSource) return { error: badSource } as const;
  const auth = bearerToken(c);
  if (auth.error) return { error: auth.error } as const;
  const params = repoParams(c);
  if ('error' in params) return { error: params.error } as const;

  const sha = c.req.query('sha');
  if (!sha || !SHA_RE.test(sha)) {
    return {
      error: fail(c, 400, 'invalid_sha', 'sha must be the head commit shown'),
    } as const;
  }
  const path = contextPath(c.req.query('path'), allowRoot);
  if (path === null) {
    return {
      error: fail(c, 400, 'invalid_path', 'Invalid file path'),
    } as const;
  }

  const lookup = await resolveHead(auth.token, params.base, params.pr_number);
  if (!lookup.ok) {
    if ('unavailable' in lookup) {
      return {
        error: fail(
          c,
          404,
          'head_unavailable',
          'The repository this pull request comes from is no longer available',
        ),
      } as const;
    }
    return {
      error: upstreamError(c, lookup.result, params.pr_number),
    } as const;
  }
  const { head } = lookup;
  if (head.sha !== sha.toLowerCase()) {
    return {
      error: fail(
        c,
        409,
        'stale_head',
        'This pull request has new commits since the page loaded',
        { headSha: head.sha },
      ),
    } as const;
  }
  return {
    token: auth.token,
    head,
    path,
    prNumber: params.pr_number,
    contentsUrl: `/repos/${encodeURIComponent(head.owner)}/${encodeURIComponent(head.repo)}/contents/${encodePath(path)}?ref=${head.sha}`,
  } as const;
}

interface GithubContentItem {
  type?: unknown;
  name?: unknown;
  path?: unknown;
  size?: unknown;
  encoding?: unknown;
  content?: unknown;
}

const ENTRY_TYPES: Record<string, ContextEntry['type']> = {
  file: 'file',
  dir: 'dir',
  symlink: 'symlink',
  submodule: 'submodule',
};

/** Folder entries GitHub listed under `folder`, folders first, then by name. */
export function shapeEntries(
  items: GithubContentItem[],
  folder: string,
): ContextEntry[] {
  const seen = new Set<string>();
  const entries: ContextEntry[] = [];
  for (const item of items) {
    const type = typeof item.type === 'string' ? ENTRY_TYPES[item.type] : null;
    if (!type || typeof item.name !== 'string' || typeof item.path !== 'string')
      continue;
    // Only direct children with a sane path; anything else is skipped.
    const expected = folder ? `${folder}/${item.name}` : item.name;
    if (item.path !== expected || contextPath(item.path, false) === null)
      continue;
    if (seen.has(item.path)) continue;
    seen.add(item.path);
    entries.push({
      name: item.name,
      path: item.path,
      type,
      size: type === 'file' && typeof item.size === 'number' ? item.size : null,
    });
  }
  return entries
    .sort((a, b) =>
      (a.type === 'dir') === (b.type === 'dir')
        ? a.name.localeCompare(b.name, 'en')
        : a.type === 'dir'
          ? -1
          : 1,
    )
    .slice(0, MAX_CONTEXT_ENTRIES);
}

function decodeBase64(text: string): Uint8Array | null {
  try {
    const bin = atob(text.replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** UTF-8 text, or null for anything that looks binary (NUL bytes, invalid UTF-8). */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

const notFound = (c: Ctx, what: string) =>
  fail(c, 404, 'not_found', `No ${what} at this path in the pull request`);

export const contextRoutes = new Hono()
  .get('/context/tree', async (c) => {
    const req = await contextRequest(c, true);
    if ('error' in req) return req.error;
    const result = await githubFetch(req.contentsUrl, req.token);
    if (!result.ok) {
      if (result.status === 404) return notFound(c, 'folder');
      return upstreamError(c, result, req.prNumber);
    }
    if (!Array.isArray(result.data)) {
      return fail(c, 400, 'not_a_folder', 'This path is not a folder');
    }
    const items = result.data as GithubContentItem[];
    c.header('cache-control', 'private, no-store');
    return c.json<ContextTreeResponse>({
      headSha: req.head.sha,
      path: req.path,
      entries: shapeEntries(items, req.path),
      truncated: items.length >= MAX_CONTEXT_ENTRIES,
    });
  })
  .get('/context/file', async (c) => {
    const req = await contextRequest(c, false);
    if ('error' in req) return req.error;
    const result = await githubFetch(req.contentsUrl, req.token);
    if (!result.ok) {
      if (result.status === 404) return notFound(c, 'file');
      return upstreamError(c, result, req.prNumber);
    }
    c.header('cache-control', 'private, no-store');
    const base = { headSha: req.head.sha, path: req.path };
    const unsupported = (
      reason: ContextUnsupportedReason,
      size: number | null = null,
    ) =>
      c.json<ContextFileResponse>({
        ...base,
        kind: 'unsupported',
        reason,
        size,
      });

    if (Array.isArray(result.data)) return unsupported('directory');
    const item = (result.data ?? {}) as GithubContentItem;
    const size = typeof item.size === 'number' ? item.size : null;
    if (item.type === 'submodule') return unsupported('submodule');
    // GitHub follows a symlink to a file and answers with the target, under
    // the target's path: show it as a symlink, not as this path's content.
    if (item.type === 'symlink' || item.path !== req.path) {
      return unsupported('symlink');
    }
    if (item.type !== 'file') {
      return c.json({ error: 'Unexpected GitHub response' }, 502);
    }
    if (size === null || size > MAX_CONTEXT_FILE_BYTES) {
      return unsupported('too_large', size);
    }
    // Over 1 MB GitHub sends no content (`encoding: none`).
    if (item.encoding !== 'base64' || typeof item.content !== 'string') {
      return unsupported('too_large', size);
    }
    const bytes = decodeBase64(item.content);
    if (!bytes || bytes.length > MAX_CONTEXT_FILE_BYTES) {
      return c.json({ error: 'Unexpected GitHub response' }, 502);
    }
    const content = decodeText(bytes);
    if (content === null) return unsupported('binary', size);
    return c.json<ContextFileResponse>({
      ...base,
      kind: 'text',
      content,
      size,
    });
  });
