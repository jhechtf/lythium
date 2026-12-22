<script lang="ts">
import '../app.css';
import ToastPortal from '#components/toast/toastPortal.svelte';
import favicon from '#lib/assets/logos/lythium-icon-dark.svg';
import Command from '../components/command/command.svelte';

let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<Command />
<ToastPortal />

{@render children?.()}
