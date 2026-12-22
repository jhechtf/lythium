<script lang="ts" module>
  import type { OpenContextFile } from '#lib/review/contextBrowser.svelte.ts';

  export type ContextFileCardProps = {
    file: OpenContextFile;
    id?: string;
    onclose: () => void;
    onretry: () => void;
  };

  const KB = 1024;
  const size = (bytes: number) =>
    bytes < KB ? `${bytes} B` : `${Math.round(bytes / KB).toLocaleString('en')} KB`;
</script>

<script lang="ts">
  let { file, id, onclose, onretry }: ContextFileCardProps = $props();

  const data = $derived(file.load.state === 'ready' ? file.load.data : null);
  // One trailing newline ends the last line; it isn't another line.
  const lines = $derived(
    data?.kind === 'text' && data.content !== ''
      ? data.content.replace(/\r?\n$/, '').split(/\r?\n/)
      : [],
  );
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
      <pre class="source"><code>{#each lines as line, i (i)}<span class="row"><span class="ln" aria-hidden="true">{i + 1}</span><span class="text">{line}</span></span>{/each}</code></pre>
    {/if}
  </div>
</article>

<style>
  @reference "#app.css";

  .context-file {
    border: 1px dashed var(--color-card-border-token);
    border-radius: var(--radius-md);
    background-color: var(--color-card-token);
    scroll-margin-top: --spacing(4);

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
    padding: 2px 6px;
    border-radius: var(--radius-sm);
    background-color: light-dark(var(--color-slate-100), #21262d);
    color: var(--color-muted-token);
    font-size: 11px;
    font-weight: var(--font-weight-semibold);
  }

  .path {
    min-width: 0;
    color: var(--color-on-card-token);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 13px;
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .meta {
    color: var(--color-muted-token);
    font-size: 12px;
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
    font-size: 13px;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 2px;
    }
  }

  .note {
    padding: --spacing(3);
    color: var(--color-muted-token);
    font-size: 13px;
    line-height: 1.5;
  }

  .error {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: --spacing(1);
    color: var(--color-danger-token);
  }

  .source {
    max-height: 70vh;
    margin: 0;
    padding: --spacing(2) 0;
    overflow: auto;
    color: var(--color-on-card-token);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.6;
    tab-size: 4;
  }

  .row {
    display: flex;
  }

  .ln {
    flex-shrink: 0;
    width: 4.5em;
    padding-right: 1em;
    color: var(--color-subtle-token);
    text-align: right;
    user-select: none;
  }

  .text {
    padding-right: 1em;
    white-space: pre;
  }
</style>
