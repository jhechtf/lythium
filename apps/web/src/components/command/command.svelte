<script lang="ts" module>
export type CommandProps = {
	show?: boolean;
};
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { on } from 'svelte/events';
	import CommandPalette, {
		type CommandPaletteCommand,
	} from '#components/commandPalette/commandPalette.svelte';
	import { commands } from './command.svelte.js';
	import {
		currentPlatform,
		isApplePlatform,
		isOpenShortcut,
		openShortcutLabel,
	} from './openShortcut.js';

	let { show = $bindable(false) }: CommandProps = $props();
	let dialogEl: HTMLDialogElement;

	// Read in the browser after mount so the server render and hydration agree.
	let apple = $state(false);
	const openShortcut = $derived(openShortcutLabel(apple));

	onMount(() => {
		apple = isApplePlatform(currentPlatform());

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

<svelte:window onkeydown={(e) => {
  if (isOpenShortcut(e, apple)) {
    e.preventDefault();
    show = true;
  }
}} />

<dialog bind:this={dialogEl} aria-label="Command palette">
	<!-- Only commands are searched and nothing is selectable yet, so only Esc is advertised. -->
	<CommandPalette
		bind:query={search}
		commands={filteredResults}
		{openShortcut}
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
