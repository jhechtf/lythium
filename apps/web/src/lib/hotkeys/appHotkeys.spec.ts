import {
  findAppHotkeyConflicts,
  formatForDisplay,
} from '@tanstack/svelte-hotkeys';
import { describe, expect, it } from 'vitest';
import { appHotkeys, hotkeyDefaults } from './appHotkeys';

describe('app hotkeys', () => {
  it('has no conflicting shortcuts on any platform', () => {
    expect(findAppHotkeyConflicts(appHotkeys)).toEqual([]);
  });

  it.each([
    ['mac', '⌘K'],
    ['windows', 'Ctrl+K'],
    ['linux', 'Ctrl+K'],
  ] as const)('labels the palette shortcut on %s', (platform, label) => {
    const { formatForDisplay: options } = hotkeyDefaults(platform);
    expect(formatForDisplay('Mod+K', { ...options, platform })).toBe(label);
  });

  it.each(['mac', 'windows', 'linux'] as const)(
    'labels help as the character it types on %s',
    (platform) => {
      const { formatForDisplay: options } = hotkeyDefaults(platform);
      expect(
        formatForDisplay(appHotkeys['review.help'].defaultHotkey, {
          ...options,
          platform,
        }),
      ).toBe('?');
    },
  );
});
