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

	let { show = $bindable(false) }: CommandProps = $props();
	let dialogEl: HTMLDialogElement;

	onMount(() => {
		const off = on(dialogEl, 'close', (_e) => {
      show = false;
		});

		if (show) {
			dialogEl.showModal();
		}

		return () => {
			off();
		};
	});

  let search = $state('');

  $effect(() => {
    if(show) {
      dialogEl.showModal();
    }
  });

  const filteredResults: CommandPaletteCommand[] = $derived(
    commands.entities
      .filter(([key, cmdDef]) => {
        return search === '' || key.includes(search) || cmdDef.title.includes(search);
      })
      .map(([key, cmdDef]) => ({ id: key, title: cmdDef.title, icon: cmdDef.icon })),
  );
</script>

<svelte:body onkeydown={(e) => {
  if(e.key === 'k' && e.metaKey) {
    e.preventDefault();
    show = true;
  }
}} />

<dialog bind:this={dialogEl} aria-label="Command palette">
	<CommandPalette bind:query={search} commands={filteredResults} />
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
