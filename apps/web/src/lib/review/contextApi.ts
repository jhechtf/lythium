import type {
  ContextFileResponse,
  ContextTreeResponse,
} from '@lythium/api/types';
import { apiCall } from './guidedApi.ts';

/**
 * Browser calls for unchanged files (LYT-119). They go to the page's own
 * `context/…` endpoints, which add the session token; the API picks the
 * repository and commit from GitHub, so only the shown head sha and a path
 * are sent.
 */

type Fetch = typeof globalThis.fetch;

/** The base path of a PR's context endpoints, e.g. `/pr/acme/web/7/context`. */
export function contextBase(owner: string, repo: string, number: number) {
  return `/pr/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${number}/context`;
}

export function createContextApi(
  base: string,
  fetch: Fetch = (...a) => globalThis.fetch(...a),
) {
  const query = (sha: string, path: string) =>
    new URLSearchParams({ sha, path }).toString();
  return {
    tree: (sha: string, path: string) =>
      apiCall<ContextTreeResponse>(
        fetch,
        `${base}/tree?${query(sha, path)}`,
        'Could not list this folder',
      ),
    file: (sha: string, path: string) =>
      apiCall<ContextFileResponse>(
        fetch,
        `${base}/file?${query(sha, path)}`,
        'Could not load this file',
      ),
  };
}

export type ContextApi = ReturnType<typeof createContextApi>;
