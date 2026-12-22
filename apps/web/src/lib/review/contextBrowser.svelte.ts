import type {
  ContextEntry,
  ContextFileResponse,
  ContextTreeResponse,
} from '@lythium/api/types';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type { ContextApi } from './contextApi.ts';
import type { ApiError, ApiResult } from './guidedApi.ts';

/**
 * Unchanged files a reviewer opens for context (LYT-119), for one PR at one
 * head sha. Nothing is requested until the reviewer asks: a folder is listed
 * when browsed or expanded, a file is read when picked. Nothing is saved, and
 * none of it touches Viewed marks, groups or progress. A new PR or head gets
 * a new instance; `dispose` makes late answers for the old one land nowhere.
 */

export type Load<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'error'; error: ApiError };

export type FolderListing = Pick<ContextTreeResponse, 'entries' | 'truncated'>;

export type OpenContextFile = {
  path: string;
  load: Load<ContextFileResponse>;
};

const STALE_MESSAGE =
  'This pull request has new commits since the page loaded. Reload to browse its files.';

export class ContextBrowser {
  readonly headSha: string;
  readonly #api: ContextApi;
  #disposed = false;
  /** Bumped by every open/close, so only the latest file read lands. */
  #fileRequest = 0;

  /** Folder being browsed (`''` = repository root); null until asked. */
  root = $state<string | null>(null);
  /** Listings by full folder path. */
  readonly folders = new SvelteMap<string, Load<FolderListing>>();
  /** Expanded folders below the browsed one. */
  readonly expanded = new SvelteSet<string>();
  /** The unchanged file shown as read-only text. */
  open = $state<OpenContextFile | null>(null);

  constructor(api: ContextApi, headSha: string) {
    this.#api = api;
    this.headSha = headSha.toLowerCase();
  }

  /** Answers for another head are as good as a `stale_head` error. */
  #check<T extends { headSha: string }>(result: ApiResult<T>): Load<T> {
    if (!result.ok) {
      return {
        state: 'error',
        error:
          result.error.code === 'stale_head'
            ? { ...result.error, message: STALE_MESSAGE }
            : result.error,
      };
    }
    if (result.data?.headSha?.toLowerCase() !== this.headSha) {
      return {
        state: 'error',
        error: { status: 409, code: 'stale_head', message: STALE_MESSAGE },
      };
    }
    return { state: 'ready', data: result.data };
  }

  /** Browse a folder by its full path; `''` is the repository root. */
  browse(path: string) {
    this.root = path;
    void this.loadFolder(path);
  }

  /** Stop browsing; the changed files are all that is left. */
  stopBrowsing() {
    this.root = null;
  }

  toggle(path: string) {
    if (this.expanded.delete(path)) return;
    this.expanded.add(path);
    void this.loadFolder(path);
  }

  /** Lists a folder once; after an error, asking again tries again. */
  async loadFolder(path: string) {
    const current = this.folders.get(path);
    if (current && current.state !== 'error') return;
    this.folders.set(path, { state: 'loading' });
    const result = await this.#api.tree(this.headSha, path);
    if (this.#disposed) return;
    const load = this.#check(result);
    this.folders.set(
      path,
      load.state === 'ready'
        ? {
            state: 'ready',
            data: {
              entries: dedupe(load.data.entries),
              truncated: load.data.truncated,
            },
          }
        : load,
    );
  }

  /**
   * Show an unchanged file. Symlinks and submodules have no text to read, so
   * they say so without a request.
   */
  async openFile(entry: Pick<ContextEntry, 'path' | 'type'>) {
    const id = ++this.#fileRequest;
    const { path } = entry;
    if (entry.type === 'symlink' || entry.type === 'submodule') {
      this.open = {
        path,
        load: {
          state: 'ready',
          data: {
            headSha: this.headSha,
            path,
            kind: 'unsupported',
            reason: entry.type,
            size: null,
          },
        },
      };
      return;
    }
    this.open = { path, load: { state: 'loading' } };
    const result = await this.#api.file(this.headSha, path);
    // A later pick, a close or a new head wins over this answer.
    if (this.#disposed || id !== this.#fileRequest) return;
    const load = this.#check(result);
    if (load.state === 'ready' && load.data.path !== path) {
      this.open = {
        path,
        load: {
          state: 'error',
          error: { status: 502, message: 'Could not load this file' },
        },
      };
      return;
    }
    this.open = { path, load };
  }

  close() {
    this.#fileRequest++;
    this.open = null;
  }

  dispose() {
    this.#disposed = true;
    this.#fileRequest++;
  }
}

function dedupe(entries: readonly ContextEntry[]): ContextEntry[] {
  const seen = new Set<string>();
  return entries.filter((e) => !seen.has(e.path) && !!seen.add(e.path));
}
