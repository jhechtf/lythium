<script lang="ts" module>
  import type { ReviewNavigator } from '#lib/review/reviewNavigator.svelte.ts';

  export type ReviewHotkeysProps = {
    navigator: ReviewNavigator;
    /** `?`: show every shortcut. */
    onhelp: () => void;
    /** `Shift+I`: show or hide the PR info panel. */
    ontoggleinfo: () => void;
  };
</script>

<script lang="ts">
  import { createHotkey } from '@tanstack/svelte-hotkeys';
  import { type AppHotkeyId, appHotkeys } from '#lib/hotkeys/appHotkeys.ts';
  import { keyBelongsElsewhere } from '#lib/review/reviewNavigator.svelte.ts';

  let { navigator, onhelp, ontoggleinfo }: ReviewHotkeysProps = $props();

  /**
   * Each action says whether it used the key; only then is its default (say,
   * scrolling on an arrow key) prevented. `native` keys stay with a focused
   * button, link or tree, which act on them themselves.
   */
  function bind(id: AppHotkeyId, run: () => boolean, native = false) {
    createHotkey(
      appHotkeys[id],
      (event) => {
        if (keyBelongsElsewhere(event, { native })) return;
        if (run()) event.preventDefault();
      },
      { preventDefault: false, stopPropagation: false },
    );
  }

  bind('review.nextFile', () => navigator.nextFile());
  bind('review.previousFile', () => navigator.previousFile());
  bind('review.nextLine', () => navigator.nextLine(), true);
  bind('review.previousLine', () => navigator.previousLine(), true);
  bind('review.open', () => navigator.open(), true);
  bind('review.back', () => navigator.back());
  const help = () => {
    onhelp();
    return true;
  };
  bind('review.help', help);
  bind('review.helpShifted', help);
  bind('review.togglePrInfo', () => {
    ontoggleinfo();
    return true;
  });
</script>
