<script lang="ts">
  import { type HotkeyPlatform, HotkeysProvider } from '@tanstack/svelte-hotkeys';
  import type { ComponentProps } from 'svelte';
  import { appHotkeys, hotkeyDefaults } from '#lib/hotkeys/appHotkeys.ts';
  import Page from './+page.svelte';

  // Test wrapper: the review page under the app's hotkeys provider, with a
  // fixed platform, as the root layout provides it.
  let {
    platform,
    data,
  }: { platform: HotkeyPlatform } & ComponentProps<typeof Page> = $props();
</script>

<HotkeysProvider {appHotkeys} defaultOptions={hotkeyDefaults(platform)}>
  <Page {data} />
</HotkeysProvider>
