<script lang="ts" module>
  import type { ContextEntry, DiffFile } from '@lythium/api/types';
  import type { ContextApi } from '#lib/review/contextApi.ts';

  /** Where unchanged files are read from: this PR at the head the diff shows. */
  export type ContextSource = {
    api: ContextApi;
    headSha: string;
  };

  /** The reviewer's own Viewed marks, at the head sha the diff shows. */
  export type ViewedMarks = {
    /** Files already marked viewed when the page loaded. */
    paths: string[];
    /** Saves one file's mark; rejects if it wasn't saved. */
    save: (path: string, viewed: boolean) => Promise<void>;
  };

  export type ReviewWorkspaceProps = {
    /** Every file the PR changes. */
    files: DiffFile[];
    /** Without marks, files have no Viewed checkbox. */
    viewed?: ViewedMarks;
    /** Why Viewed marks are off, when they are. */
    viewedNotice?: string;
    /** Without it, only changed files can be opened. */
    contextFiles?: ContextSource;
  };
</script>

<script lang="ts">
  import { SearchIcon } from 'lucide-svelte';
  import { Debounced } from 'runed';
  import { tick, untrack } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import ContextFileCard from '#components/contextFileCard/contextFileCard.svelte';
  import ContextTree from '#components/contextTree/contextTree.svelte';
  import DiffCard, {
    LARGE_DIFF_LINES,
  } from '#components/diffCard/diffCard.svelte';
  import ReviewFileTree from '#components/reviewFileTree/reviewFileTree.svelte';
  import { ContextBrowser } from '#lib/review/contextBrowser.svelte.ts';
  import {
    buildFileTree,
    filesInTreeOrder,
    filterFiles,
  } from '#lib/review/fileTree.ts';

  let { files, viewed, viewedNotice, contextFiles }: ReviewWorkspaceProps =
    $props();

  let query = $state('');
  // Filtering mounts and unmounts whole diffs, so wait for a pause in typing.
  const filter = new Debounced(() => query, 150);
  let selected = $state<string | null>(null);
  // Only files the reviewer opened or closed; the rest use the default. Kept
  // here, not in the cards, so filtering doesn't lose it.
  const toggled = new SvelteMap<string, boolean>();
  // Viewed files start collapsed. Marks are separate from `toggled`: opening a
  // viewed file doesn't unmark it, and closing a file doesn't mark it.
  const viewedPaths = new SvelteSet<string>(untrack(() => viewed?.paths));
  const saving = new SvelteSet<string>();
  let viewedError = $state('');

  const tree = $derived(buildFileTree(filterFiles(files, filter.current)));
  const visible = $derived(filesInTreeOrder(tree));

  const anchor = (path: string) => `file-${path}`;
  const isOpen = (file: DiffFile) =>
    toggled.get(file.filename) ??
    (!viewedPaths.has(file.filename) && file.changes <= LARGE_DIFF_LINES);

  async function setViewed(path: string, next: boolean) {
    if (!viewed || saving.has(path)) return;
    const before = toggled.get(path);
    const mark = (on: boolean) =>
      on ? viewedPaths.add(path) : viewedPaths.delete(path);
    viewedError = '';
    mark(next);
    // Back to the default for its new mark: collapsed once viewed.
    toggled.delete(path);
    saving.add(path);
    try {
      await viewed.save(path, next);
    } catch {
      mark(!next);
      if (before !== undefined && !toggled.has(path)) toggled.set(path, before);
      viewedError = `Couldn’t save ${path} as ${next ? 'viewed' : 'not viewed'}. Try again.`;
    } finally {
      saving.delete(path);
    }
  }

  // Unchanged files (LYT-119): nothing is listed or read until asked, and a
  // new PR or head starts over. They stay out of the counts, the Viewed marks
  // and the cards below; a changed path always opens its diff.
  const browser = $derived(
    contextFiles
      ? new ContextBrowser(contextFiles.api, contextFiles.headSha)
      : null,
  );
  $effect(() => {
    const current = browser;
    return () => current?.dispose();
  });
  const changedPaths = $derived(new Set(files.map((f) => f.filename)));
  const CONTEXT_ANCHOR = 'context-file';
  let contextSection: HTMLElement | undefined = $state();

  async function browseFolder(path: string) {
    browser?.browse(path);
    await tick();
    contextSection?.scrollIntoView({ block: 'nearest' });
  }

  async function openContext(entry: ContextEntry) {
    if (!browser) return;
    if (changedPaths.has(entry.path)) return jumpTo(entry.path);
    const opening = browser.openFile(entry);
    await tick();
    const card = document.getElementById(CONTEXT_ANCHOR);
    card?.scrollIntoView({ block: 'start' });
    card?.focus({ preventScroll: true });
    await opening;
  }

  async function jumpTo(path: string) {
    selected = path;
    toggled.set(path, true);
    await tick();
    document.getElementById(anchor(path))?.scrollIntoView({ block: 'start' });
  }
</script>

<!-- Figma "Review layout" (node 21:482): file navigation and diff workspace. -->
<div class="review">
  <nav class="files" aria-label="Files">
    <div class="files-inner">
      <p class="label">Files</p>
      <ReviewFileTree
        nodes={tree}
        {selected}
        onselect={jumpTo}
        onbrowse={browser ? browseFolder : undefined}
      />
      {#if browser}
        <div bind:this={contextSection}>
          <ContextTree
            {browser}
            changed={changedPaths}
            {selected}
            onchanged={jumpTo}
            onopen={openContext}
          />
        </div>
      {/if}
    </div>
  </nav>

  <section class="workspace" aria-labelledby="files-review">
    <header>
      <h2 id="files-review">Files Review</h2>
      <p class="summary" role="status">
        Showing {visible.length} of {files.length} changed
        {files.length === 1 ? 'file' : 'files'}.
      </p>
      {#if viewedNotice}
        <p class="summary">{viewedNotice}</p>
      {/if}
      {#if viewedError}
        <p class="error" role="alert">{viewedError}</p>
      {/if}
    </header>

    {#if browser?.open}
      {@const open = browser.open}
      <ContextFileCard
        file={open}
        id={CONTEXT_ANCHOR}
        onclose={() => browser?.close()}
        onretry={() => browser?.openFile({ path: open.path, type: 'file' })}
      />
    {/if}

    <label class="filter">
      <SearchIcon size={13} aria-hidden="true" />
      <span class="sr-only">Filter files</span>
      <input type="search" placeholder="Filter files..." bind:value={query}>
    </label>

    {#each visible as file (file.filename)}
      <DiffCard
        {file}
        id={anchor(file.filename)}
        viewed={viewedPaths.has(file.filename)}
        viewedBusy={saving.has(file.filename)}
        onviewedchange={viewed
          ? (next) => setViewed(file.filename, next)
          : undefined}
        bind:open={
          () => isOpen(file),
          (open) => {
            if (open !== isOpen(file)) toggled.set(file.filename, open);
          }
        }
      />
    {:else}
      <p class="empty">
        {files.length === 0
          ? 'This pull request has no changed files to show.'
          : `No changed files match “${filter.current.trim()}”.`}
      </p>
    {/each}
  </section>
</div>

<style>
  .review {
    --border: light-dark(#e2e8f0, #21262d);
    --muted: light-dark(#475569, #8b949e);
    --surface: light-dark(#ffffff, #1a1d24);

    display: flex;
    flex: 1 1 0;
    min-width: 0;
  }

  .files {
    flex-shrink: 0;
    width: 248px;
    border-right: 1px solid var(--border);
    background-color: var(--surface);
  }

  /* The tree stays in view, with its own scrollbar, while the diffs scroll. */
  .files-inner {
    position: sticky;
    top: 0;
    max-height: 100vh;
    padding: 16px;
    overflow-y: auto;
  }

  .label {
    margin-bottom: 12px;
    color: light-dark(#94a3b8, #8b949e);
    font-size: 12px;
    font-weight: var(--font-weight-bold);
    text-transform: uppercase;
  }

  .workspace {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
    padding: 20px;
    background-color: light-dark(#f8fafc, #1a1d24);
  }

  h2 {
    color: light-dark(#0f172a, #c9d1d9);
    font-size: 22px;
    font-weight: var(--font-weight-bold);
  }

  .error {
    color: light-dark(#b91c1c, #f85149);
    font-size: 13px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .summary,
  .empty {
    color: var(--muted);
    font-size: 13px;
    line-height: 1.5;
  }

  .filter {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 200px;
    padding: 5px 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background-color: var(--surface);
    color: var(--muted);

    &:focus-within {
      outline: 2px solid light-dark(#2563eb, #1f6feb);
      outline-offset: -1px;
    }

    & input {
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: light-dark(#0f172a, #c9d1d9);
      font-size: 13px;
    }
  }

  @media (max-width: 768px) {
    .files {
      display: none;
    }
  }
</style>
