<script lang="ts" module>
  import type { Icon, IconProps } from 'lucide-svelte';
  import type { Component } from 'svelte';
  import type { ClassValue } from 'svelte/elements';

  /** A file the reviewer opened recently, shown by its repository path. */
  export type CommandPaletteFile = {
    id: string;
    path: string;
  };

  /** A command the palette can run. `shortcut` is one entry per key, e.g. `['⌘', 'M']`. */
  export type CommandPaletteCommand = {
    id: string;
    title: string;
    /** Optional detail shown beneath the title. */
    description?: string;
    icon?: Component<IconProps> | typeof Icon;
    shortcut?: readonly string[];
  };

  /** A key hint in the palette footer. */
  export type CommandPaletteHint = 'navigate' | 'open' | 'close';

  export const allCommandPaletteHints: readonly CommandPaletteHint[] = ['navigate', 'open', 'close'];

  export type CommandPaletteProps = {
    /** Search text; bind to it to filter results outside the palette. */
    query?: string;
    recentFiles?: readonly CommandPaletteFile[];
    commands?: readonly CommandPaletteCommand[];
    /** The `id` of the highlighted file or command. */
    activeId?: string;
    /** Shortcut that opens the palette, shown before the search input. */
    openShortcut?: string;
    placeholder?: string;
    emptyMessage?: string;
    /**
     * Footer key hints to show. Defaults to all of them, as in the design; callers that
     * don't wire up a hint's action should leave it out.
     */
    hints?: readonly CommandPaletteHint[];
    class?: ClassValue;
  };
</script>

<script lang="ts">
  import '@fontsource/geist-mono/400.css';
  import { FileIcon } from 'lucide-svelte';

  let {
    query = $bindable(''),
    recentFiles = [],
    commands = [],
    activeId,
    openShortcut = '⌘K / Ctrl+K',
    placeholder = 'Search files, commands, jump to line…',
    emptyMessage = 'No results found.',
    hints = allCommandPaletteHints,
    class: className,
  }: CommandPaletteProps = $props();

  const uid = $props.id();
  const listboxId = `${uid}-results`;
  const optionId = (id: string) => `${uid}-option-${id}`;

  const hasResults = $derived(recentFiles.length > 0 || commands.length > 0);
  const activeOptionId = $derived(
    activeId !== undefined &&
      (recentFiles.some((file) => file.id === activeId) ||
        commands.some((command) => command.id === activeId))
      ? optionId(activeId)
      : undefined,
  );
</script>

<!--
  Figma "command-palette-overlay" (node 85:4159). Presentation only: the caller supplies
  results and the active row, and owns opening, filtering and selection.
-->
<div class={['command-palette', className]}>
  <div class="command-palette__search">
    <span class="command-palette__open-shortcut" aria-hidden="true">{openShortcut}</span>
    <input
      type="text"
      class="command-palette__input"
      {placeholder}
      aria-label="Search"
      role="combobox"
      aria-expanded={hasResults}
      aria-controls={listboxId}
      aria-autocomplete="list"
      aria-activedescendant={activeOptionId}
      autocomplete="off"
      spellcheck="false"
      bind:value={query}
    />
    <kbd class="command-palette__chip">Esc</kbd>
  </div>

  <div id={listboxId} class="command-palette__results" role="listbox" aria-label="Results">
    {#if recentFiles.length > 0}
      <!-- biome-ignore lint/a11y/useSemanticElements: an ARIA group is the listbox's way to label a section of options -->
      <div class="command-palette__group" role="group" aria-labelledby="{uid}-recent">
        <div id="{uid}-recent" class="command-palette__label">Recent Files</div>
        {#each recentFiles as file (file.id)}
          {@const active = file.id === activeId}
          <div
            id={optionId(file.id)}
            class="command-palette__item"
            role="option"
            tabindex="-1"
            aria-selected={active}
            data-active={active}
          >
            <span class="command-palette__icon command-palette__icon--file">
              <FileIcon size={16} aria-hidden="true" />
            </span>
            <span class="command-palette__text command-palette__text--path">{file.path}</span>
            {#if active}
              <span class="command-palette__trailing">
                <kbd class="command-palette__chip">↵ Open</kbd>
              </span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if commands.length > 0}
      <!-- biome-ignore lint/a11y/useSemanticElements: an ARIA group is the listbox's way to label a section of options -->
      <div class="command-palette__group" role="group" aria-labelledby="{uid}-commands">
        <div id="{uid}-commands" class="command-palette__label">Commands</div>
        {#each commands as command (command.id)}
          {@const active = command.id === activeId}
          <div
            id={optionId(command.id)}
            class="command-palette__item"
            role="option"
            tabindex="-1"
            aria-selected={active}
            data-active={active}
          >
            <span class="command-palette__icon">
              {#if command.icon}
                <command.icon size={14} aria-hidden="true" />
              {/if}
            </span>
            {#if command.description}
              <span class="command-palette__body">
                <span class="command-palette__text">{command.title}</span>
                <span class="command-palette__text command-palette__description">
                  {command.description}
                </span>
              </span>
            {:else}
              <span class="command-palette__text">{command.title}</span>
            {/if}
            {#if active || command.shortcut?.length}
              <span class="command-palette__trailing">
                {#if command.shortcut?.length}
                  <kbd class="command-palette__keys">
                    {#each command.shortcut as key, i (i)}
                      <kbd class="command-palette__key">{key}</kbd>
                    {/each}
                  </kbd>
                {/if}
                {#if active}
                  <kbd class="command-palette__chip">↵ Open</kbd>
                {/if}
              </span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if !hasResults}
      <div class="command-palette__empty">{emptyMessage}</div>
    {/if}
  </div>

  {#if hints.length > 0}
    <div class="command-palette__footer">
      {#if hints.includes('navigate')}
        <span class="command-palette__hint">
          <kbd class="command-palette__key">↑↓</kbd>
          <span>Navigate</span>
        </span>
      {/if}
      {#if hints.includes('open')}
        <span class="command-palette__hint">
          <kbd class="command-palette__key">↵</kbd>
          <span>Open</span>
        </span>
      {/if}
      {#if hints.includes('close')}
        <span class="command-palette__hint">
          <kbd class="command-palette__key">Esc</kbd>
          <span>Close</span>
        </span>
      {/if}
    </div>
  {/if}
</div>

<style>
  @reference "#app.css";

  .command-palette {
    display: flex;
    flex-direction: column;
    width: 100%;
    overflow: hidden;
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-lg);
    background-color: var(--color-palette-token);
    box-shadow: 0 --spacing(4) --spacing(10) rgb(0 0 0 / 0.5);
    color: var(--color-muted-token);
    font-size: var(--text-ui);
    line-height: normal;
    text-align: left;
  }

  .command-palette__search {
    display: flex;
    align-items: center;
    gap: --spacing(2.5);
    padding: --spacing(3.5) --spacing(4);
    border-bottom: 1px solid var(--color-card-border-token);
    font-size: var(--text-sm);

    /* The input itself has no outline, so the search row shows keyboard focus. */
    &:has(.command-palette__input:focus-visible) {
      outline: 2px solid var(--color-focus-token);
      outline-offset: -2px;
    }
  }

  .command-palette__open-shortcut {
    flex-shrink: 0;
    font-family: 'Geist Mono', var(--font-mono);
    color: var(--color-blue-600);
  }

  .command-palette__input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-on-card-token);
    font: inherit;
    outline: none;

    &::placeholder {
      color: var(--color-secondary-token);
      opacity: 1;
    }
  }

  .command-palette__results {
    display: flex;
    flex-direction: column;
    max-height: 50vh;
    overflow-y: auto;
    padding-block: --spacing(1.5);
  }

  .command-palette__group {
    display: flex;
    flex-direction: column;
  }

  .command-palette__label {
    padding: --spacing(1) --spacing(4);
    font-size: var(--text-2xs);
    font-weight: var(--font-weight-bold);
    letter-spacing: 1.2px;
    text-transform: uppercase;
    color: var(--color-secondary-token);
  }

  .command-palette__group + .command-palette__group .command-palette__label {
    padding-top: --spacing(2);
  }

  .command-palette__item {
    display: flex;
    align-items: center;
    gap: --spacing(2.5);
    min-height: 33px;
    padding: --spacing(2) --spacing(3);

    &[data-active='true'] {
      background-color: var(--color-palette-active-token);
      color: var(--color-on-card-token);
    }
  }

  .command-palette__icon {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
  }

  .command-palette__icon--file {
    color: var(--color-subdued-token);
  }

  .command-palette__text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .command-palette__body {
    display: flex;
    flex-direction: column;
    gap: --spacing(0.5);
    min-width: 0;
  }

  .command-palette__description {
    font-size: var(--text-2xs);
    color: var(--color-secondary-token);
  }

  .command-palette__text--path {
    font-family: 'Geist Mono', var(--font-mono);
  }

  .command-palette__trailing {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: --spacing(2);
    margin-left: auto;
  }

  .command-palette__keys {
    display: inline-flex;
    gap: --spacing(1);
    font: inherit;
  }

  .command-palette__chip,
  .command-palette__key {
    display: inline-flex;
    flex-shrink: 0;
    border: 1px solid var(--color-card-border-token);
    background-color: var(--color-palette-inset-token);
    font-family: 'Geist Mono', var(--font-mono);
    line-height: normal;
    color: var(--color-secondary-token);
  }

  .command-palette__chip {
    padding: --spacing(0.5) --spacing(1.5);
    border-radius: var(--radius-sm);
    font-size: var(--text-2xs);
  }

  .command-palette__key {
    padding: --spacing(0.5) 5px;
    border-radius: 3px;
    font-size: var(--text-2xs);
  }

  .command-palette__empty {
    padding: --spacing(4);
    text-align: center;
  }

  .command-palette__footer {
    display: flex;
    align-items: center;
    gap: --spacing(4);
    padding: --spacing(2) --spacing(4);
    border-top: 1px solid var(--color-card-border-token);
    background-color: var(--color-palette-inset-token);
    font-size: var(--text-2xs);
    color: var(--color-secondary-token);
  }

  .command-palette__hint {
    display: inline-flex;
    align-items: center;
    gap: 5px;

    .command-palette__key {
      padding-block: 1px;
      background-color: var(--color-palette-token);
    }
  }
</style>
