<script lang="ts" module>
  import type { DiffFile } from '@lythium/api/types';
  import type { GroupingEditor } from '#lib/review/groupingEditor.svelte.ts';

  export type ManualGroupingProps = {
    editor: GroupingEditor;
    files: DiffFile[];
    onclose: () => void;
  };
</script>

<script lang="ts">
  import { ChevronDownIcon, FileIcon, PlusIcon } from 'lucide-svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import Alert from '#components/alert/alert.svelte';
  import Badge from '#components/badge/badge.svelte';
  import Button from '#components/button/button.svelte';
  import DiffLine from '#components/diffLine/diffLine.svelte';
  import DiffStats from '#components/diffStats/diffStats.svelte';
  import {
    type LineRange,
    rangeLabel,
    spanOf,
    wholeFileOnly,
  } from '#lib/review/grouping.ts';
  import { orderedGroups } from '#lib/review/guided.ts';
  import { parsePatch } from '#lib/review/patch.ts';

  let { editor, files, onclose }: ManualGroupingProps = $props();

  let newName = $state('');
  /** Clicking diff lines picks a range instead of the whole file. */
  let selectLines = $state(false);
  let showAssigned = $state(false);
  const open = new SvelteSet<string>();
  /** First clicked line per file, waiting for the second. */
  const anchors = new SvelteMap<string, number>();

  const groupsLoad = $derived(editor.review.groups);
  const groups = $derived(orderedGroups(editor.savedGroups));
  const unassigned = $derived(
    new Set(groupsLoad.state === 'ready' ? groupsLoad.data.unassigned : []),
  );
  const listed = $derived(
    showAssigned ? files : files.filter((f) => unassigned.has(f.filename)),
  );
  const pickCount = $derived(editor.picks.size);
  const blocked = $derived(editor.writesBlocked || editor.saving);

  async function addGroup(event: SubmitEvent) {
    event.preventDefault();
    if (await editor.createGroup(newName)) newName = '';
  }

  function toggle(path: string, checked: boolean) {
    if (checked) editor.pick(path);
    else {
      editor.unpick(path);
      anchors.delete(path);
    }
  }

  function clickLine(path: string, line: number, extend: boolean) {
    const anchor = anchors.get(path);
    if (anchor !== undefined || extend) {
      editor.pick(path, spanOf(anchor ?? line, line));
      anchors.delete(path);
    } else {
      editor.pick(path, { start: line, end: line });
      anchors.set(path, line);
    }
  }

  function setBound(path: string, bound: 'start' | 'end', value: number) {
    const current = editor.picks.get(path) ?? { start: value, end: value };
    const next: LineRange = { ...current, [bound]: value };
    editor.pick(path, next);
    anchors.delete(path);
  }

  const inRange = (range: LineRange | null | undefined, n: number | null) =>
    !!range && n !== null && n >= range.start && n <= range.end;

  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;
</script>

<div class="section-head">
  <h3>Custom diff groups</h3>
  <form class="add-group" onsubmit={addGroup}>
    <input
      type="text"
      aria-label="New group name"
      placeholder="New group name"
      bind:value={newName}
      disabled={blocked}
    />
    <Button type="submit" disabled={blocked || !newName.trim()}>
      <PlusIcon size="14" aria-hidden="true" />
      Add Group
    </Button>
  </form>
</div>

{#if groupsLoad.state === 'error'}
  <Alert variant="warning">
    The saved groups couldn't be loaded: {groupsLoad.error.message}.
    <button
      type="button"
      class="custom link"
      onclick={() => editor.review.refreshGroups()}>Try again</button
    >
  </Alert>
{:else if groupsLoad.state === 'loading'}
  <p class="muted" role="status">Loading saved groups…</p>
{:else if groups.length === 0}
  <p class="muted">No groups yet. Add one, then add files to it.</p>
{:else}
  <ol class="groups" aria-label="Saved groups">
    {#each groups as group (group.id)}
      <li class="group">
        <div class="group-head">
          <span class="name">{group.name}</span>
          <Badge class="px-2 py-0.5">
            {plural(group.files.length, 'file', 'files')}
          </Badge>
          <Button
            variant="secondary"
            class="add-files"
            disabled={blocked || pickCount === 0}
            aria-label="Add {pickCount} selected to {group.name}"
            onclick={() => editor.addPicksTo(group.id)}
          >
            Add selected{pickCount > 0 ? ` (${pickCount})` : ''}
          </Button>
        </div>
        {#if group.files.length > 0}
          <ul class="entries">
            {#each group.files as entry, index (index)}
              {@const label = rangeLabel(entry)}
              <li>
                <FileIcon size="14" aria-hidden="true" />
                <span class="path">{entry.path}</span>
                {#if label}<Badge class="px-2 py-0.5 range">{label}</Badge>{/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="muted">No files yet.</p>
        {/if}
      </li>
    {/each}
  </ol>
{/if}

{#if editor.manualError}
  <Alert
    onclose={() => {
      editor.manualError = null;
    }}
  >
    Not saved: {editor.manualError}
  </Alert>
{/if}
{#if editor.manualNotice}
  <p class="notice" role="status">{editor.manualNotice}</p>
{/if}

<hr />

<div class="section-head">
  <h3>
    Unassigned files ({plural(unassigned.size, 'file', 'files')} left)
  </h3>
  <div class="toggles">
    <label>
      <input type="checkbox" bind:checked={showAssigned} />
      Show grouped files
    </label>
    <label>
      <input
        type="checkbox"
        role="switch"
        aria-checked={selectLines}
        bind:checked={selectLines}
      />
      Select lines
    </label>
  </div>
</div>
{#if selectLines}
  <p class="muted">
    Open a file's diff and click a line, then another, to pick the new-file
    lines between them. Shift-click extends a pick.
  </p>
{/if}

{#if files.length === 0}
  <p class="muted">This pull request changes no files.</p>
{:else if listed.length === 0}
  <p class="muted">Every changed file is in a group.</p>
{:else}
  <ul class="files" aria-label="Changed files">
    {#each listed as file (file.filename)}
      {@const path = file.filename}
      {@const range = editor.picks.get(path)}
      {@const picked = editor.picks.has(path)}
      {@const whole = wholeFileOnly(file)}
      {@const label = range ? rangeLabel({ startLine: range.start, endLine: range.end }) : null}
      <li class={['file', picked && 'picked']}>
        <div class="file-row">
          <input
            type="checkbox"
            aria-label="Select {path}"
            checked={picked}
            disabled={blocked}
            onchange={(e) => toggle(path, (e.target as HTMLInputElement).checked)}
          />
          <FileIcon size="14" aria-hidden="true" />
          <span class="path">{path}</span>
          {#if label}<Badge class="px-2 py-0.5 range">{label}</Badge>{/if}
          {#if !unassigned.has(path)}<span class="muted small">grouped</span>{/if}
          <DiffStats additions={file.additions} deletions={file.deletions} />
          <button
            type="button"
            class="custom expand"
            aria-expanded={open.has(path)}
            aria-label="Diff preview of {path}"
            onclick={() => {
              if (open.has(path)) open.delete(path);
              else open.add(path);
            }}
          >
            <ChevronDownIcon size="14" aria-hidden="true" />
          </button>
        </div>
        {#if open.has(path)}
          {@const hunks = parsePatch(file.patch)}
          <div class="preview">
            {#if whole}
              <p class="muted small">{whole}</p>
            {:else if selectLines}
              <div class="bounds">
                <label>
                  From line
                  <input
                    type="number"
                    min="1"
                    value={range?.start ?? ''}
                    disabled={blocked}
                    oninput={(e) => setBound(path, 'start', (e.target as HTMLInputElement).valueAsNumber)}
                  />
                </label>
                <label>
                  to
                  <input
                    type="number"
                    min="1"
                    value={range?.end ?? ''}
                    disabled={blocked}
                    oninput={(e) => setBound(path, 'end', (e.target as HTMLInputElement).valueAsNumber)}
                  />
                </label>
                {#if range}
                  <button
                    type="button"
                    class="custom link"
                    onclick={() => {
                      editor.pick(path);
                      anchors.delete(path);
                    }}>Use whole file</button
                  >
                {/if}
              </div>
            {/if}
            {#if hunks.length > 0}
              <div class="rows">
                {#each hunks as hunk, h (h)}
                  <div class="hunk">{hunk.header}</div>
                  {#each hunk.rows as row, r (r)}
                    <div class={['line', inRange(range, row.newNumber) && 'in-range']}>
                      {#if selectLines && !whole && row.newNumber !== null}
                        {@const n = row.newNumber}
                        <button
                          type="button"
                          class="custom pick-line"
                          aria-label="Line {n} of {path}"
                          aria-pressed={inRange(range, n)}
                          disabled={blocked}
                          onclick={(e) => clickLine(path, n, e.shiftKey)}
                        ></button>
                      {/if}
                      <DiffLine
                        type={row.type}
                        oldNumber={row.oldNumber}
                        newNumber={row.newNumber}
                        code={row.code}
                      />
                    </div>
                  {/each}
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<footer class="footer">
  <p class="muted">
    {pickCount > 0
      ? `${plural(pickCount, 'selection', 'selections')} ready to add`
      : 'Select files or lines, then add them to a group.'}
    {#if pickCount > 0}
      <button
        type="button"
        class="custom link"
        onclick={() => {
          editor.picks.clear();
          anchors.clear();
        }}>Clear</button
      >
    {/if}
  </p>
  <Button onclick={onclose}>Done</Button>
</footer>

<style>
  @reference "#app.css";

  h3 {
    font-size: var(--text-sm);
    font-weight: var(--font-weight-bold);
  }

  .section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(2) --spacing(4);
  }

  .add-group {
    display: flex;
    gap: --spacing(2);

    & input {
      min-width: 0;
      padding: --spacing(1.5) --spacing(3);
      border: 1px solid var(--color-card-border-token);
      border-radius: var(--radius-md);
      background-color: var(--color-card-token);
      color: inherit;
      font-size: var(--text-sm);
    }

    & :global(.button) {
      gap: --spacing(1.5);
    }
  }

  .muted {
    color: var(--color-muted-token);
    font-size: var(--text-sm);
  }

  .small {
    font-size: var(--text-xs);
  }

  .notice {
    color: var(--color-success-token);
    font-size: var(--text-sm);
  }

  .link {
    margin-left: --spacing(1);
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-link-token);
    font-size: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  hr {
    border: 0;
    border-top: 1px solid var(--color-card-border-token);
  }

  .groups,
  .files {
    display: flex;
    flex-direction: column;
    gap: --spacing(3);
  }

  .group,
  .file {
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-lg);
    background-color: var(--color-card-token);
  }

  .file.picked {
    border-color: var(--color-focus-token);
  }

  .group-head,
  .file-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: --spacing(2);
    padding: --spacing(3) --spacing(4);
  }

  .group-head :global(.add-files) {
    margin-left: auto;
  }

  .name {
    font-size: var(--text-sm);
    font-weight: var(--font-weight-semibold);
  }

  .entries {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
    padding: 0 --spacing(4) --spacing(3) --spacing(6);

    & li {
      display: flex;
      align-items: center;
      gap: --spacing(2);
      font-size: var(--text-sm);
    }
  }

  .group > .muted {
    padding: 0 --spacing(4) --spacing(3) --spacing(6);
  }

  .path {
    flex: 1 1 auto;
    min-width: 0;
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }

  :global(.badge.range) {
    --background-color: light-dark(var(--color-blue-50), #0d2a4a);
    --text-color: var(--color-link-token);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .toggles {
    display: flex;
    gap: --spacing(4);
    font-size: var(--text-sm);

    & label {
      display: inline-flex;
      align-items: center;
      gap: --spacing(1.5);
    }

    & input {
      accent-color: var(--color-focus-token);
    }
  }

  .file-row input[type='checkbox'] {
    accent-color: var(--color-focus-token);
  }

  .expand {
    padding: --spacing(1);
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--color-muted-token);
    cursor: pointer;

    &[aria-expanded='true'] :global(svg) {
      rotate: 180deg;
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
    }
  }

  .preview {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
    padding: 0 --spacing(4) --spacing(3);
  }

  .bounds {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: --spacing(3);
    font-size: var(--text-sm);

    & input {
      width: --spacing(20);
      margin-left: --spacing(1);
      padding: --spacing(1) --spacing(2);
      border: 1px solid var(--color-card-border-token);
      border-radius: var(--radius-sm);
      background-color: var(--color-card-token);
      color: inherit;
    }
  }

  .rows {
    overflow-x: auto;
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-md);
    font-size: var(--text-xs);
  }

  .hunk {
    padding: --spacing(1) --spacing(2);
    background-color: var(--color-inset-token);
    color: var(--color-hunk-token);
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .line {
    position: relative;
    display: flex;

    &.in-range {
      box-shadow: inset 3px 0 0 var(--color-focus-token);
    }

    &.in-range :global(.diff-line) {
      --diff-line-bg: light-dark(var(--color-blue-50), #0d2a4a);
    }
  }

  /* Covers the gutter, so clicking a line number picks the line. */
  .pick-line {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 1;
    width: 76px;
    border: 0;
    background: none;
    cursor: pointer;

    &:hover,
    &[aria-pressed='true'] {
      background-color: rgb(from var(--color-focus-token) r g b / 0.15);
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: -2px;
    }
  }

  .footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(2);
    padding-top: --spacing(4);
    border-top: 1px solid var(--color-card-border-token);
  }
</style>
