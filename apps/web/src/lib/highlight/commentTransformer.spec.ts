import type { ReviewThread } from '@lythium/api/types';
import { describe, expect, it } from 'vitest';
import { type DiffHunk, parsePatch } from '#lib/review/patch.ts';
import { commentTransformer, readCommentTarget } from './commentTransformer.ts';
// The patch of command.svelte in PR #185, with the review comments GitHub has
// on it and the code each one landed on.
import pr185 from './fixtures/pr-185-command.json' with { type: 'json' };
import { createDiffHighlighter } from './highlighter.ts';

const highlighter = await createDiffHighlighter();
const hunks = parsePatch(pr185.patch);

const thread = (id: string, side: 'LEFT' | 'RIGHT', line: number) =>
  ({ id, side, line, isOutdated: false }) as ReviewThread;

const render = (hunk: DiffHunk, threads: ReviewThread[] = []) =>
  highlighter.renderRows(pr185.filename, hunk.rows, [
    commentTransformer(hunk.rows, threads),
  ]);

const decode = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

/** Each rendered line's comment position, code, and the slot after it. */
const lines = (html: string) =>
  html
    .slice(html.indexOf('<code>') + '<code>'.length, html.indexOf('</code>'))
    .split('\n')
    .map((line) => ({
      target: readCommentTarget({
        dataset: {
          commentSide: /data-comment-side="(\w+)"/.exec(line)?.[1],
          commentLine: /data-comment-line="(\d+)"/.exec(line)?.[1],
        },
      }),
      code: decode(line),
      slot: /data-comment-slot="([^"]*)"/.exec(line)?.[1],
    }));

describe('commentTransformer', () => {
  it('gives every line of the PR #185 patch its GitHub position', async () => {
    for (const hunk of hunks) {
      expect(
        lines(await render(hunk)).map(({ target, code }) => ({ target, code })),
      ).toEqual(
        hunk.rows.map((row) => ({
          target:
            row.type === 'removed'
              ? { side: 'LEFT', line: row.oldNumber }
              : { side: 'RIGHT', line: row.newNumber },
          code: row.code,
        })),
      );
    }
  });

  it.each(pr185.comments)(
    'agrees with GitHub about $side line $line',
    async ({ side, line, code }) => {
      const all = (
        await Promise.all(hunks.map((hunk) => render(hunk)))
      ).flatMap(lines);
      const matches = all.filter(
        ({ target }) => target?.side === side && target.line === line,
      );
      expect(matches.map((match) => match.code)).toEqual([code]);
    },
  );

  it('puts a slot after the commented line only, by side', async () => {
    const [hunk] = parsePatch('@@ -1,2 +1,2 @@\n const a = 1;\n-old\n+new');
    const threads = [
      thread('T_new', 'RIGHT', 2),
      thread('T_old', 'LEFT', 2),
      thread('T_context', 'LEFT', 1),
    ];
    const slots = lines(await render(hunk, threads)).map(({ slot }) => slot);
    expect(slots).toEqual(['T_context', 'T_old', 'T_new']);
  });

  it('keeps a row ending in a carriage return as it is', async () => {
    const [hunk] = parsePatch('@@ -0,0 +1,2 @@\n+a\r\r\n+b');
    expect(hunk.rows[0].code).toBe('a\r');
    const html = await render(hunk, [thread('T_1', 'RIGHT', 1)]);
    expect(html).not.toContain('\r');
    expect(lines(html)).toEqual([
      { target: { side: 'RIGHT', line: 1 }, code: 'a\r', slot: 'T_1' },
      { target: { side: 'RIGHT', line: 2 }, code: 'b', slot: undefined },
    ]);
  });

  it('keeps markup in the source as text', async () => {
    const [hunk] = parsePatch('@@ -0,0 +1 @@\n+<img src=x onerror=alert(1)>');
    const html = await render(hunk);
    expect(html).not.toContain('<img');
    expect(lines(html)[0].code).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('readCommentTarget', () => {
  it('refuses elements without a valid position', () => {
    for (const dataset of [
      {},
      { commentSide: 'RIGHT' },
      { commentSide: 'RIGHT', commentLine: '0' },
      { commentSide: 'UP', commentLine: '3' },
    ]) {
      expect(readCommentTarget({ dataset })).toBeNull();
    }
  });
});
