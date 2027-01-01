import { tick } from 'svelte';

/**
 * Folding a file takes away the lines being read, which would leave the
 * reviewer further down the page. Runs `change`, then scrolls so `header`
 * stays where it was.
 */
export async function keepInPlace(
  header: Element | null | undefined,
  change: () => void,
) {
  const before = header?.getBoundingClientRect().top;
  change();
  await tick();
  if (!header?.isConnected || before === undefined) return;
  window.scrollBy({
    top: header.getBoundingClientRect().top - before,
    behavior: 'instant',
  });
}
