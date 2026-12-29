<script lang="ts">
	import { type HotkeyPlatform, HotkeysProvider } from '@tanstack/svelte-hotkeys';
	import { appHotkeys, hotkeyDefaults } from '#lib/hotkeys/appHotkeys.ts';
	import Command from './command.svelte';

	// Test wrapper: the palette under the app's hotkeys provider, with a fixed platform.
	let { platform, show = false }: { platform: HotkeyPlatform; show?: boolean } = $props();
</script>

<HotkeysProvider {appHotkeys} defaultOptions={hotkeyDefaults(platform)}>
	<Command {show} />
</HotkeysProvider>
