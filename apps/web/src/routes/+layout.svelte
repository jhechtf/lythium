<script lang="ts">
import '../app.css';
import { HotkeysProvider } from '@tanstack/svelte-hotkeys';
import ToastPortal from '#components/toast/toastPortal.svelte';
import faviconDark from '#lib/assets/logos/lythium-icon-dark.svg';
import faviconLight from '#lib/assets/logos/lythium-icon-light.svg';
import { appHotkeys, hotkeyDefaults } from '#lib/hotkeys/appHotkeys.ts';
import Command from '../components/command/command.svelte';

let { children, data } = $props();
</script>

<svelte:head>
	<link rel="icon" href={faviconDark} media="(prefers-color-scheme: light)" />
	<link rel="icon" href={faviconLight} media="(prefers-color-scheme: dark)" />
</svelte:head>

<HotkeysProvider {appHotkeys} defaultOptions={hotkeyDefaults(data.hotkeyPlatform)}>
	<Command />
	<ToastPortal />

	{@render children?.()}
</HotkeysProvider>
