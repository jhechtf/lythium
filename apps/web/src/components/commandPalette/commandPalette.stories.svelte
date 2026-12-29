<script lang="ts" module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { GitMergeIcon, MessageCircleIcon } from 'lucide-svelte';
  import CommandPalette, {
    type CommandPaletteCommand,
    type CommandPaletteFile,
  } from './commandPalette.svelte';

  // Illustrative fixtures from the Figma design (node 85:4159). Stories only: the app
  // supplies its own recent files and commands.
  const recentFiles: CommandPaletteFile[] = [
    { id: 'file:src/api/routes/admin.ts', path: 'src/api/routes/admin.ts' },
    { id: 'file:src/api/middleware/auth.ts', path: 'src/api/middleware/auth.ts' },
    { id: 'file:src/config/permissions.yaml', path: 'src/config/permissions.yaml' },
  ];

  const commands: CommandPaletteCommand[] = [
    { id: 'pr.merge', title: 'Merge pull request', icon: GitMergeIcon, shortcut: ['⌘', 'M'] },
    { id: 'pr.info.toggle', title: 'Hide PR info', shortcut: ['⇧', 'I'] },
    { id: 'review.comment.add', title: 'Add review comment', icon: MessageCircleIcon },
  ];

  const commandsWithoutShortcuts: CommandPaletteCommand[] = commands.map(
    ({ shortcut: _shortcut, ...command }) => command,
  );

  const commandsWithDescriptions: CommandPaletteCommand[] = [
    { ...commands[0], description: 'Merge into the base branch' },
    ...commands.slice(1),
  ];

  const { Story } = defineMeta({
    component: CommandPalette,
    args: {
      recentFiles,
      commands,
      activeId: recentFiles[0].id,
    },
    tags: ['autodocs'],
  });
</script>

{#snippet frame(args: Record<string, unknown>, scheme: 'light' | 'dark' = 'dark')}
  <div
    style="color-scheme: {scheme}; width: 560px"
    class="bg-canvas-token p-6"
  >
    <CommandPalette {...args} />
  </div>
{/snippet}

<!-- Matches the Figma frame: recent files, commands with and without key hints, and the first file active. -->
<Story name="Default">
  {#snippet template(args)}
    {@render frame(args)}
  {/snippet}
</Story>

<!-- An active command shows its key hint and the Open hint. -->
<Story name="Active command" args={{ activeId: 'pr.merge' }}>
  {#snippet template(args)}
    {@render frame(args)}
  {/snippet}
</Story>

<!-- Without recent files the Recent Files section is hidden. -->
<Story name="No recent files" args={{ recentFiles: [], activeId: undefined }}>
  {#snippet template(args)}
    {@render frame(args)}
  {/snippet}
</Story>

<!-- Commands without a `shortcut` show no key hint. -->
<Story name="Commands without shortcuts" args={{ commands: commandsWithoutShortcuts }}>
  {#snippet template(args)}
    {@render frame(args)}
  {/snippet}
</Story>

<!-- A command with a `description` shows it beneath the title; the others are unchanged. -->
<Story name="Command descriptions" args={{ commands: commandsWithDescriptions }}>
  {#snippet template(args)}
    {@render frame(args)}
  {/snippet}
</Story>

<!-- How the app shows it today: commands only, and only the Esc hint, since navigation and opening aren't wired yet. -->
<Story
  name="Commands only"
  args={{
    recentFiles: [],
    activeId: undefined,
    placeholder: 'Search commands…',
    openShortcut: 'Ctrl+K',
    hints: ['close'],
  }}
>
  {#snippet template(args)}
    {@render frame(args)}
  {/snippet}
</Story>

<!-- No results for the current query. -->
<Story name="No results" args={{ recentFiles: [], commands: [], activeId: undefined, query: 'zzz' }}>
  {#snippet template(args)}
    {@render frame(args)}
  {/snippet}
</Story>

<!-- Colours resolve with `light-dark()`; this forces the light scheme. -->
<Story name="Light">
  {#snippet template(args)}
    {@render frame(args, 'light')}
  {/snippet}
</Story>
