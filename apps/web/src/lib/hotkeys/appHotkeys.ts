import {
  defineAppHotkeys,
  type HotkeyPlatform,
  type HotkeysProviderOptions,
} from '@tanstack/svelte-hotkeys';

/**
 * Every keyboard shortcut in the app. Declare a shortcut here, then register its action in the
 * component that owns it: `createHotkey(appHotkeys['palette.open'], () => …)`.
 *
 * `Mod` is ⌘ on Apple platforms and Ctrl elsewhere.
 */
export const appHotkeys = defineAppHotkeys({
  'palette.open': {
    hotkey: 'Mod+K',
    meta: { name: 'Open command palette' },
  },
  // Review page (LYT-126), registered by ReviewHotkeys.
  'review.nextFile': { hotkey: 'J', meta: { name: 'Next file' } },
  'review.previousFile': { hotkey: 'K', meta: { name: 'Previous file' } },
  'review.nextLine': { hotkey: 'ArrowDown', meta: { name: 'Next line' } },
  'review.previousLine': { hotkey: 'ArrowUp', meta: { name: 'Previous line' } },
  'review.open': { hotkey: 'Enter', meta: { name: 'Open or expand' } },
  'review.back': { hotkey: 'Escape', meta: { name: 'Return or close' } },
  // `?` is Shift+/ on most layouts. Registered both by its key and as the
  // shifted character, since the event reports `?` with Shift held; opening
  // help twice is harmless.
  'review.help': { hotkey: 'Shift+/', meta: { name: 'Show all shortcuts' } },
  'review.helpShifted': {
    hotkey: 'Shift+?' as never,
    meta: { name: 'Show all shortcuts' },
  },
  'review.togglePrInfo': {
    hotkey: 'Shift+I',
    meta: { name: 'Toggle PR info' },
  },
});

export type AppHotkeyId = keyof typeof appHotkeys;

declare module '@tanstack/svelte-hotkeys' {
  interface Register {
    appHotkeys: typeof appHotkeys;
  }
}

/** Provider defaults for a platform. Labels read `⌘K` on Apple platforms and `Ctrl+K` elsewhere. */
export function hotkeyDefaults(
  platform: HotkeyPlatform,
): HotkeysProviderOptions {
  return {
    platform,
    formatForDisplay: { separatorToken: platform === 'mac' ? '' : null },
  };
}
