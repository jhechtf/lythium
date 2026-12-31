<script lang="ts" module>
  // Geist Mono Regular and SemiBold, as in diffs (Latin subsets ship per
  // unicode-range, loaded on demand).
  import '@fontsource/geist-mono/400.css';
  import '@fontsource/geist-mono/600.css';
  import type { OpenContextFile } from '#lib/review/contextBrowser.svelte.ts';
  import type { DiffHunk } from '#lib/review/patch.ts';

  export type ContextFileCardProps = {
    file: OpenContextFile;
    id?: string;
    onclose: () => void;
    onretry: () => void;
  };

  const KB = 1024;
  const size = (bytes: number) =>
    bytes < KB ? `${bytes} B` : `${Math.round(bytes / KB).toLocaleString('en')} KB`;

  /** The whole file as one hunk of unchanged rows, so diff highlighting reads it. */
  const sourceHunk = (lines: string[]): DiffHunk => ({
    header: '',
    rows: lines.map((code, i) => ({
      type: 'context',
      oldNumber: i + 1,
      newNumber: i + 1,
      code,
    })),
  });
</script>

<script lang="ts">
  import { highlightRows, rowTokenSlots } from '#lib/highlight/rowTokens.svelte.ts';

  let { file, id, onclose, onretry }: ContextFileCardProps = $props();

  const data = $derived(file.load.state === 'ready' ? file.load.data : null);
  // One trailing newline ends the last line; it isn't another line.
  const lines = $derived(
    data?.kind === 'text' && data.content !== ''
      ? data.content.replace(/\r?\n$/, '').split(/\r?\n/)
      : [],
  );

  // Lines render as plain text first, then pick up syntax tokens as they load.
  // Each file (and each load of it) gets fresh slots, and the previous run is
  // stopped, so late tokens can't land on another file.
  const hunks = $derived(lines.length > 0 ? [sourceHunk(lines)] : []);
  const tokens = $derived(rowTokenSlots(hunks));
  $effect(() => {
    if (hunks.length === 0) return;
    return highlightRows(file.path, hunks, tokens);
  });

  const unsupported = $derived.by(() => {
    if (data?.kind !== 'unsupported') return null;
    switch (data.reason) {
      case 'binary':
        return 'This file looks binary, so it isn’t shown as text.';
      case 'too_large':
        return `This file is too large to show here${data.size ? ` (${size(data.size)})` : ''}.`;
      case 'symlink':
        return 'This is a symbolic link. Its target isn’t shown.';
      case 'submodule':
        return 'This is a submodule: it points to another repository, whose files aren’t shown.';
      default:
        return 'This path is a folder, not a file.';
    }
  });
</script>

<!-- Read-only source of a file the PR didn't change. Not a diff: no Viewed
     mark, no comments, and it doesn't count towards changed files. -->
<article class="context-file" {id} aria-labelledby="context-file-path" tabindex="-1">
  <header>
    <span class="kind">Unchanged file · read-only</span>
    <h3 class="path" id="context-file-path">{file.path}</h3>
    {#if data?.kind === 'text'}
      <span class="meta">
        {lines.length.toLocaleString('en')}
        {lines.length === 1 ? 'line' : 'lines'} · {size(data.size)}
      </span>
    {/if}
    <button type="button" class="custom close" onclick={onclose}>
      Close<span class="sr-only"> {file.path}</span>
    </button>
  </header>

  <div class="body">
    {#if file.load.state === 'loading'}
      <p class="note" role="status">Loading file…</p>
    {:else if file.load.state === 'error'}
      <div class="note error" role="alert">
        <p>{file.load.error.message}</p>
        {#if file.load.error.code !== 'stale_head'}
          <button type="button" class="custom retry" onclick={onretry}>
            Try again
          </button>
        {/if}
      </div>
    {:else if unsupported}
      <p class="note">{unsupported}</p>
    {:else if lines.length === 0}
      <p class="note">This file is empty.</p>
    {:else}
      <!-- One line, so no template whitespace lands inside the `pre`. Tokens are rendered as text, never as HTML. -->
      <pre class="source"><code>{#each lines as line, i (i)}{@const lineTokens = tokens[0]?.[i]?.value}<span class="row"><span class="ln" aria-hidden="true">{i + 1}</span><span class="text">{#if lineTokens}{#each lineTokens as token, index (index)}<span class="token" class:italic={token.italic} class:bold={token.bold} class:underline={token.underline} style:--token-light={token.light} style:--token-dark={token.dark}>{token.content}</span>{/each}{:else}{line}{/if}</span></span>{/each}</code></pre>
    {/if}
  </div>
</article>

<style>
  @reference "#app.css";

  .context-file {
    border: 1px dashed var(--color-card-border-token);
    border-radius: var(--radius-md);
    background-color: var(--color-card-token);
    scroll-margin-top: calc(var(--sticky-top, 0px) + --spacing(4));

    &:focus {
      outline: none;
    }
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: --spacing(1) --spacing(3);
    padding: --spacing(2) --spacing(3);
    border-bottom: 1px solid var(--color-card-border-token);
  }

  .kind {
    padding: --spacing(0.5) --spacing(1.5);
    border-radius: var(--radius-sm);
    background-color: light-dark(var(--color-slate-100), #21262d);
    color: var(--color-muted-token);
    font-size: var(--text-xs);
    line-height: var(--text-xs--line-height);
    font-weight: var(--font-weight-semibold);
  }

  .path {
    min-width: 0;
    color: var(--color-on-card-token);
    font-family: 'Geist Mono', var(--font-mono);
    font-size: var(--text-sm);
    line-height: var(--text-sm--line-height);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .meta {
    color: var(--color-muted-token);
    font-size: var(--text-xs);
    line-height: var(--text-xs--line-height);
  }

  .close {
    margin-left: auto;
  }

  .close,
  .retry {
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-link-token);
    font-size: var(--text-sm);
    line-height: var(--text-sm--line-height);
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: --spacing(0.5);
    }
  }

  .note {
    padding: --spacing(3);
    color: var(--color-muted-token);
    font-size: var(--text-sm);
    line-height: var(--leading-normal);
  }

  .error {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: --spacing(1);
    color: var(--color-danger-token);
  }

  /*
   * The context row colors of `<DiffLine>` (`rowPalette.context`), which token
   * colors are checked against for 4.5:1 contrast.
   */
  .source {
    max-height: 70vh;
    margin: 0;
    padding: --spacing(2) 0;
    overflow: auto;
    background-color: light-dark(#ffffff, #161b22);
    color: light-dark(#24292f, #c9d1d9);
    font-family: 'Geist Mono', var(--font-mono);
    font-size: var(--text-xs);
    font-weight: var(--font-weight-normal);
    line-height: var(--leading-relaxed);
    tab-size: 4;
  }

  .row {
    display: flex;
  }

  .ln {
    flex-shrink: 0;
    width: --spacing(14);
    padding-right: --spacing(3);
    color: var(--color-subtle-token);
    text-align: right;
    user-select: none;
  }

  .text {
    padding-right: --spacing(3);
    white-space: pre;
  }

  .token {
    color: light-dark(var(--token-light), var(--token-dark));

    &.italic {
      font-style: italic;
    }

    &.bold {
      font-weight: var(--font-weight-bold);
    }

    &.underline {
      text-decoration: underline;
    }
  }
</style>
