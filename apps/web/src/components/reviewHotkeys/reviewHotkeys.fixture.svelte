<script lang="ts">
  import { HotkeysProvider } from '@tanstack/svelte-hotkeys';
  import Command from '#components/command/command.svelte';
  import { appHotkeys, hotkeyDefaults } from '#lib/hotkeys/appHotkeys.ts';
  import type { ReviewNavigator } from '#lib/review/reviewNavigator.svelte.ts';
  import ReviewHotkeys from './reviewHotkeys.svelte';

  // Test wrapper: the review keys beside the command palette, as on the page.
  let {
    navigator,
    onhelp,
    ontoggleinfo,
  }: {
    navigator: ReviewNavigator;
    onhelp: () => void;
    ontoggleinfo: () => void;
  } = $props();
</script>

<HotkeysProvider {appHotkeys} defaultOptions={hotkeyDefaults('windows')}>
  <Command />
  <ReviewHotkeys {navigator} {onhelp} {ontoggleinfo} />
  <label>Notes <textarea></textarea></label>
</HotkeysProvider>
