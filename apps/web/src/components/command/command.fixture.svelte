<script lang="ts">
	import { type HotkeyPlatform, HotkeysProvider } from '@tanstack/svelte-hotkeys';
	import { appHotkeys, hotkeyDefaults } from '#lib/hotkeys/appHotkeys.ts';
	import Command from './command.svelte';
	import type { RegisterCommandArgs } from './command.svelte.js';
	import CommandScope from './commandScope.fixture.svelte';

	// Test wrapper: the palette under the app's hotkeys provider, with a fixed
	// platform. The wrapper owns `show`, as a page does, and reports it back;
	// `mounted` stands in for entering and leaving the page that owns it.
	// `scoped` is a command owned by a section that lives while `scopeMounted`.
	let {
		platform,
		show = false,
		mounted = true,
		scoped,
		scopedGroup,
		scopeMounted = true,
	}: {
		platform: HotkeyPlatform;
		show?: boolean;
		mounted?: boolean;
		scoped?: RegisterCommandArgs;
		scopedGroup?: string;
		scopeMounted?: boolean;
	} = $props();

	let open = $state(false);
	$effect.pre(() => {
		open = show;
	});
</script>

<HotkeysProvider {appHotkeys} defaultOptions={hotkeyDefaults(platform)}>
	{#if mounted}
		<Command bind:show={open} />
	{/if}
	{#if scoped && scopeMounted}
		<CommandScope command={scoped} group={scopedGroup} />
	{/if}
	<output data-testid="palette-show">{open}</output>
</HotkeysProvider>
