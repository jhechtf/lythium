import { describe, expect, it } from 'vitest';
import {
  isApplePlatform,
  isOpenShortcut,
  openShortcutLabel,
} from './openShortcut';

const key = (init: Partial<KeyboardEvent>) => ({
  key: 'k',
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...init,
});

describe('open shortcut', () => {
  it('detects Apple platforms', () => {
    expect(isApplePlatform('MacIntel')).toBe(true);
    expect(isApplePlatform('macOS')).toBe(true);
    expect(isApplePlatform('iPad')).toBe(true);
    expect(isApplePlatform('Win32')).toBe(false);
    expect(isApplePlatform('Linux x86_64')).toBe(false);
    expect(isApplePlatform('')).toBe(false);
  });

  it('labels the shortcut for the platform', () => {
    expect(openShortcutLabel(true)).toBe('⌘K');
    expect(openShortcutLabel(false)).toBe('Ctrl+K');
  });

  it('matches ⌘K on Apple platforms only', () => {
    expect(isOpenShortcut(key({ metaKey: true }), true)).toBe(true);
    expect(isOpenShortcut(key({ metaKey: true, key: 'K' }), true)).toBe(true);
    expect(isOpenShortcut(key({ ctrlKey: true }), true)).toBe(false);
    expect(isOpenShortcut(key({ metaKey: true }), false)).toBe(false);
  });

  it('matches Ctrl+K elsewhere', () => {
    expect(isOpenShortcut(key({ ctrlKey: true }), false)).toBe(true);
    expect(isOpenShortcut(key({ ctrlKey: true, shiftKey: true }), false)).toBe(
      false,
    );
    expect(isOpenShortcut(key({ ctrlKey: true, altKey: true }), false)).toBe(
      false,
    );
    expect(isOpenShortcut(key({ ctrlKey: true, key: 'j' }), false)).toBe(false);
    expect(isOpenShortcut(key({}), false)).toBe(false);
  });
});
