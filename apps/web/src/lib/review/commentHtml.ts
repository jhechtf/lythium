import { openLinksOutside } from './githubLinks.ts';
import type { DiffRow } from './patch.ts';

/** GitHub's grammar names that Shiki knows by another name. */
const LANGUAGES: Record<string, string> = {
  'c++': 'cpp',
  'css-less': 'less',
  'css-scss': 'scss',
  'html-basic': 'html',
  'html-vue': 'vue',
  'json-comments': 'jsonc',
};

type CodeRow = Pick<DiffRow, 'type' | 'code'>;

/**
 * Prepares a comment GitHub rendered (`bodyHtml`) for `<Markdown>`: code
 * blocks and suggested changes become `pre.code` blocks with one `.line` per
 * line, as plain text until `highlightCode` colors them. Needs a DOM, so call
 * it in the browser only.
 *
 * The HTML is trusted as it is: GitHub sanitizes it before sending it.
 */
export function commentHtml(bodyHtml: string, commentUrl: string): string {
  // Parsing this way runs no scripts and loads no images.
  const { body } = new DOMParser().parseFromString(bodyHtml, 'text/html');
  openLinksOutside(body, commentUrl);

  for (const blob of body.querySelectorAll('.js-suggested-changes-blob')) {
    const rows = suggestionRows(blob);
    // Markup we don't know: GitHub's own table is still readable.
    if (rows.length === 0) continue;
    const title = element('p', 'suggestion-title');
    title.textContent = 'Suggested change';
    const suggestion = element('div', 'suggestion');
    suggestion.setAttribute('role', 'group');
    suggestion.setAttribute('aria-label', 'Suggested change');
    suggestion.append(title, codeBlock(rows));
    blob.replaceWith(suggestion);
  }

  for (const block of body.querySelectorAll('.highlight')) {
    const pre = block.querySelector('pre');
    const grammar = /\bhighlight-(?:source|text)-(\S+)/.exec(block.className);
    if (!pre || !grammar) continue;
    const code = codeBlock(
      pre.textContent
        .replace(/\n$/, '')
        .split('\n')
        .map((line) => ({ type: 'context', code: line })),
    );
    code.dataset.language = LANGUAGES[grammar[1]] ?? grammar[1];
    block.replaceWith(code);
  }
  return body.innerHTML;
}

/** The rows of GitHub's suggestion table: the commented lines, then the new ones. */
function suggestionRows(blob: Element): CodeRow[] {
  return [
    ...blob.querySelectorAll('td.blob-code-deletion, td.blob-code-addition'),
  ].map((cell) => ({
    type: cell.matches('.blob-code-deletion') ? 'removed' : 'added',
    // A cell holds one line; any line break around it isn't part of the code.
    code: cell.textContent.replace(/\r?\n$/, ''),
  }));
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.className = className;
  return created;
}

function codeBlock(rows: CodeRow[]): HTMLPreElement {
  const code = document.createElement('code');
  for (const { type, code: text } of rows) {
    const line = element('span', `line ${type}`);
    // The line break keeps empty lines a full line tall.
    line.textContent = `${text}\n`;
    code.append(line);
  }
  const pre = element('pre', 'code');
  pre.append(code);
  return pre;
}

/**
 * Colors the code blocks of a comment shown with `commentHtml`, in place, with
 * the diffs' Shiki setup. Suggestions are in the language of `filename`, the
 * file commented on. Unknown languages and failures stay plain.
 */
export async function highlightCode(
  root: HTMLElement,
  filename: string,
  signal: AbortSignal,
): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre.code')];
  if (blocks.length === 0) return;
  const { getDiffHighlighter } = await import('#lib/highlight/highlighter.ts');
  const highlighter = await getDiffHighlighter();

  for (const block of blocks) {
    const lines = [...block.querySelectorAll<HTMLElement>('.line')];
    const rows = lines.map(
      (line): DiffRow => ({
        type: line.matches('.removed')
          ? 'removed'
          : line.matches('.added')
            ? 'added'
            : 'context',
        oldNumber: null,
        newNumber: null,
        code: line.textContent.slice(0, -1),
      }),
    );
    const { language } = block.dataset;
    const tokens = await highlighter.highlight(
      language ? `code.${language}` : filename,
      [{ header: '', rows }],
      { signal },
    );
    if (signal.aborted) return;
    tokens?.[0]?.forEach((row, index) => {
      if (!row) return;
      const spans = row.map((token) => {
        const span = document.createElement('span');
        span.textContent = token.content;
        span.style.color = `light-dark(${token.light}, ${token.dark})`;
        if (token.italic) span.style.fontStyle = 'italic';
        if (token.bold) span.style.fontWeight = 'var(--font-weight-bold)';
        if (token.underline) span.style.textDecoration = 'underline';
        return span;
      });
      lines[index].replaceChildren(...spans, '\n');
    });
  }
}
