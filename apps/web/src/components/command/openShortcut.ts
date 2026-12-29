/**
 * The shortcut that opens the command palette: ⌘K on Apple platforms, Ctrl+K elsewhere.
 */

/** Whether `platform` (e.g. `navigator.platform`) is an Apple platform that uses ⌘. */
export function isApplePlatform(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** The platform name the browser reports, or '' outside a browser. */
export function currentPlatform(): string {
  if (typeof navigator === 'undefined') return '';
  const data = (
    navigator as Navigator & { userAgentData?: { platform?: string } }
  ).userAgentData;
  return data?.platform || navigator.platform || '';
}

/** The label shown for the shortcut on the given platform. */
export function openShortcutLabel(apple: boolean): string {
  return apple ? '⌘K' : 'Ctrl+K';
}

type ShortcutEvent = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
>;

/** Whether `event` is the open shortcut: ⌘K on Apple platforms, Ctrl+K elsewhere, no other modifiers. */
export function isOpenShortcut(event: ShortcutEvent, apple: boolean): boolean {
  if (event.key.toLowerCase() !== 'k' || event.altKey || event.shiftKey)
    return false;
  return apple
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
}
