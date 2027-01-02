const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

/** A `suggestion` block the way GitHub renders it in `bodyHTML`. */
export function suggestionHtml(removed: string[], added: string[]): string {
  const row = (kind: 'deletion' | 'addition') => (code: string) =>
    `<tr class="border-0">
      <td class="blob-num blob-num-${kind} text-right" data-line-number="1"></td>
      <td class="border-0 blob-code-inner blob-code-${kind} js-blob-code-${kind} blob-code-marker-${kind}"><span class="pl-k">${escapeHtml(code)}</span></td>
    </tr>`;
  return `<div class="my-2 border rounded-2 js-suggested-changes-blob diff-view js-check-hidden-unicode" id="">
    <div class="f6 p-2"><div class="flex-auto">
      Suggested change
    </div></div>
    <div itemprop="text" class="blob-wrapper data file rounded-0" style="margin: 0; overflow-x: auto;">
      <table class="d-table tab-size mb-0 width-full" data-paste-markdown-skip=""><tbody>
        ${removed.map(row('deletion')).join('\n')}
        ${added.map(row('addition')).join('\n')}
      </tbody></table>
    </div>
    <div class="js-apply-changes"></div>
  </div>`;
}
