/**
 * Prepares the links in HTML that GitHub rendered: relative ones are resolved
 * against `base`, a page on GitHub, and all but in-page ones open a new tab.
 */
export function openLinksOutside(root: HTMLElement, base: string) {
  for (const link of root.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href') ?? '';
    if (href.startsWith('#')) continue;
    // Relative links are relative to GitHub, not to this app.
    // `URL.canParse` would be shorter, but Safari only has it from 17.
    try {
      link.setAttribute('href', new URL(href, base).href);
    } catch {
      // Not a valid URL: leave it as it is.
    }
    // Following a link must not lose the reviewer's place.
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noreferrer');
  }
}
