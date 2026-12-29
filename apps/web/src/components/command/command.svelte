<script lang="ts" module>
export type CommandProps = {
	show?: boolean;
};
</script>

<script lang="ts">
	import { createHotkey, getFormatForDisplay } from '@tanstack/svelte-hotkeys';
	import { onMount } from 'svelte';
	import { on } from 'svelte/events';
	import CommandPalette, {
		type CommandPaletteCommand,
	} from '#components/commandPalette/commandPalette.svelte';
	import { appHotkeys } from '#lib/hotkeys/appHotkeys.ts';
	import { commands } from './command.svelte.js';

	let { show = $bindable(false) }: CommandProps = $props();
	let dialogEl: HTMLDialogElement;

	const openHotkey = appHotkeys['palette.open'];
	const formatForDisplay = getFormatForDisplay();

	createHotkey(openHotkey, () => {
		show = true;
	});

	onMount(() => {
		const off = on(dialogEl, 'close', (_e) => {
      show = false;
		});

		return () => {
			off();
		};
	});

  let search = $state('');

  $effect(() => {
    if (show && !dialogEl.open) {
      dialogEl.showModal();
    }
  });

  const filteredResults: CommandPaletteCommand[] = $derived(
    commands.entities
      .filter(([key, cmdDef]) => {
        return search === '' || key.includes(search) || cmdDef.title.includes(search);
      })
      .map(([key, cmdDef]) => ({
        id: key,
        title: cmdDef.title,
        description: cmdDef.description,
        icon: cmdDef.icon,
      })),
  );
</script>

<dialog bind:this={dialogEl} aria-label="Command palette">
	<!-- Only commands are searched and nothing is selectable yet, so only Esc is advertised. -->
	<CommandPalette
		bind:query={search}
		commands={filteredResults}
		openShortcut={formatForDisplay(openHotkey.defaultHotkey)}
		placeholder="Search commands…"
		hints={['close']}
	/>
</dialog>

<style>
	dialog {
		width: min(560px, calc(100vw - 2rem));
		max-width: none;
		margin-inline: auto;
		margin-block: auto;
		padding: 0;
		border: 0;
		background: transparent;
		overflow: visible;
	}

	dialog::backdrop {
		background-color: rgb(0 0 0 / 0.45);
	}
</style>
