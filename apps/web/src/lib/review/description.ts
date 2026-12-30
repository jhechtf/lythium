/** A PR description, ready to preview and to show in full. */
export type Description = {
  /** The whole description, for `<Markdown>`. */
  html: string;
  /** Its first real paragraph on one line; empty when it has no text. */
  preview: string;
  /** Its images in order, without emoji. */
  images: string[];
};

/**
 * `Closes #12`, `Fixes LYT-69, LYT-70`, `Resolves https://…`: nothing else on the line.
 * URLs stop at a comma: if they could contain the separator, a long list of them
 * would backtrack exponentially and freeze the page.
 */
const ISSUE = String.raw`(?:[\w./-]*#\d+|[A-Z][A-Z0-9]*-\d+|https?:\/\/[^\s,]+)`;
const CLOSES_ONLY = new RegExp(
  String.raw`^(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?|part of)\b:?\s+${ISSUE}(?:(?:\s*,\s*|\s+)(?:and\s+)?${ISSUE})*\.?$`,
  'i',
);
/** The line `ly submit` puts between a rule and its stack list (`buildStackSection` in the CLI). */
const STACK_INTRO = 'Stack — managed by lythium:';

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * Reads GitHub's rendered description (`body_html`). Null when there is
 * nothing to show. Needs a DOM, so call it in the browser only.
 *
 * The HTML is trusted as it is: GitHub sanitizes it before sending it.
 */
export function readDescription(
  bodyHtml: string | null,
  prUrl: string,
): Description | null {
  if (!bodyHtml) return null;
  // Parsing this way runs no scripts and loads no images.
  const { body } = new DOMParser().parseFromString(bodyHtml, 'text/html');

  removeStackSection(body);
  for (const link of body.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href') ?? '';
    if (href.startsWith('#')) continue;
    // Relative links are relative to GitHub, not to this app.
    // `URL.canParse` would be shorter, but Safari only has it from 17.
    try {
      link.setAttribute('href', new URL(href, prUrl).href);
    } catch {
      // Not a valid URL: leave it as it is.
    }
    // Following a link must not lose the reviewer's place.
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noreferrer');
  }

  const images = [...body.querySelectorAll('img:not(.emoji)')]
    .map((img) => img.getAttribute('src') ?? '')
    .filter((src) => /^https?:\/\//i.test(src));
  const preview = previewOf(body);
  if (!preview && !body.querySelector('img, video')) return null;
  return { html: body.innerHTML, preview, images };
}

/** The page has its own stack links, so the ones `ly submit` adds are noise. */
function removeStackSection(body: HTMLElement) {
  for (const intro of body.querySelectorAll('p')) {
    if (oneLine(intro.textContent) !== STACK_INTRO) continue;
    const { previousElementSibling: rule, nextElementSibling: list } = intro;
    if (rule?.tagName !== 'HR' || list?.tagName !== 'UL') continue;
    rule.remove();
    list.remove();
    intro.remove();
  }
}

/** The first text that isn't a heading or an issue link, else the first text. */
function previewOf(body: HTMLElement): string {
  const blocks = [
    ...body.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, pre, td, summary'),
  ];
  for (const block of blocks) {
    if (/^H\d$/.test(block.tagName)) continue;
    // GitHub keeps line breaks in descriptions as <br>.
    const copy = block.cloneNode(true) as Element;
    for (const br of copy.querySelectorAll('br')) br.replaceWith('\n');
    // A list item's own text, without the lists inside it.
    for (const nested of copy.querySelectorAll('ul, ol')) nested.remove();
    const text = oneLine(
      copy.textContent
        .split('\n')
        .filter((line) => !CLOSES_ONLY.test(oneLine(line)))
        .join(' '),
    );
    if (text) return text;
  }
  return oneLine(body.textContent);
}
