import { detectPlatform } from '@tanstack/svelte-hotkeys';
import type { LayoutServerLoad } from './$types';

/** The visitor's platform, so server-rendered shortcut labels match the ones in the browser. */
export const load: LayoutServerLoad = ({ request }) => ({
  hotkeyPlatform: detectPlatform(request.headers.get('user-agent')),
});
