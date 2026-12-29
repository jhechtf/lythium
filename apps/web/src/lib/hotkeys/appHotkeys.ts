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
});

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
