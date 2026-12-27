import type { ThemeRegistration } from 'shiki/core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parsePatch } from '#lib/review/patch.ts';
import { contrastRatio, MIN_CONTRAST } from './contrast.ts';
import vscodeTheme from './fixtures/vscode-theme.json' with { type: 'json' };
import {
  createDiffHighlighter,
  type DiffHighlighter,
  languageForFile,
} from './highlighter.ts';
import { rowPalette } from './palette.ts';
import type { DiffToken } from './tokens.ts';

const text = (tokens: DiffToken[] | undefined) =>
  tokens?.map((t) => t.content).join('');

/** The light color of the token whose text includes `needle`. */
const lightColorOf = (tokens: DiffToken[] | undefined, needle: string) =>
  tokens?.find((t) => t.content.includes(needle))?.light;

describe('languageForFile', () => {
  it.each([
    ['src/app.ts', 'typescript'],
    ['a/b/Component.svelte', 'svelte'],
    ['main.rs', 'rust'],
    ['config.yml', 'yaml'],
    ['include/x.h', 'c'],
    ['lib/x.hpp', 'cpp'],
    ['Dockerfile', 'docker'],
    ['deploy/Dockerfile.prod', 'docker'],
    ['Makefile', 'make'],
    ['.env.local', 'dotenv'],
    ['scripts/run.SH', 'shellscript'],
  ])('%s → %s', (path, id) => {
    expect(languageForFile(path)).toBe(id);
  });

  it.each(['README', 'pnpm-lock.lock', 'image.png', 'notes.unknownext'])(
    '%s has no grammar',
    (path) => {
      expect(languageForFile(path)).toBeNull();
    },
  );
});

/**
 * Comments in navy and strings in maroon: dark enough to keep their color on
 * every light row, so tests can compare colors across row types.
 */
const probeTheme: ThemeRegistration = {
  name: 'probe',
  type: 'light',
  settings: [
    { settings: { foreground: '#111111', background: '#ffffff' } },
    { scope: ['comment'], settings: { foreground: '#000080' } },
    { scope: ['string'], settings: { foreground: '#800000' } },
  ],
};
const NAVY = '#000080';
const MAROON = '#800000';

describe('createDiffHighlighter', () => {
  let highlighter: DiffHighlighter;
  let probe: DiffHighlighter;

  beforeAll(async () => {
    highlighter = await createDiffHighlighter();
    probe = await createDiffHighlighter({
      light: probeTheme,
      dark: probeTheme,
    });
  });

  it('returns rows parallel to the parsed hunks, with the same text', async () => {
    const hunks = parsePatch(
      '@@ -1,3 +1,3 @@\n const a = 1;\n-let b = "x";\n+let b = "y";\n export { a };\n@@ -9 +9,2 @@ fn()\n x();\n+y();',
    );
    const result = await highlighter.highlight('a.ts', hunks);

    expect(result).not.toBeNull();
    expect(result?.map((hunk) => hunk.length)).toEqual(
      hunks.map((hunk) => hunk.rows.length),
    );
    expect(result?.map((hunk) => hunk.map(text))).toEqual(
      hunks.map((hunk) => hunk.rows.map((row) => row.code)),
    );
  });

  it('leaves a row plain when its tokens would change its text', async () => {
    // The first row ends in '\r'; joined with '\n' that becomes a CRLF,
    // which Shiki drops.
    const hunks = parsePatch('@@ -0,0 +1,2 @@\n+a\r\r\n+b');
    const [rows] = (await highlighter.highlight('a.ts', hunks)) ?? [];

    expect(hunks[0].rows.map((row) => row.code)).toEqual(['a\r', 'b']);
    expect(rows?.[0]).toBeUndefined();
    expect(text(rows?.[1])).toBe('b');
  });

  it('leaves unknown file types plain', async () => {
    const hunks = parsePatch('@@ -1 +1 @@\n-a\n+b');
    expect(await highlighter.highlight('notes.unknownext', hunks)).toBeNull();
  });

  it('tokenizes the old and new sides separately', async () => {
    // Removed lines open a comment that the new side never opens. Read as
    // one stream, the added line would be colored as a comment.
    const hunks = parsePatch(
      '@@ -1,2 +1,1 @@\n-/* old comment\n-   still old\n+const added = 1;',
    );
    const [rows] = (await probe.highlight('a.ts', hunks)) ?? [];

    expect(lightColorOf(rows?.[0], 'old comment')).toBe(NAVY);
    expect(lightColorOf(rows?.[1], 'still old')).toBe(NAVY);
    expect(rows?.[2]?.some((t) => t.content.includes('added'))).toBe(true);
    expect(lightColorOf(rows?.[2], 'added')).not.toBe(NAVY);
  });

  it('continues multiline strings and comments within a hunk', async () => {
    const hunks = parsePatch(
      '@@ -1,3 +1,3 @@\n /*\n- * removed inside the comment\n+ * added inside the comment\n  */',
    );
    const [rows] = (await probe.highlight('a.ts', hunks)) ?? [];

    expect(lightColorOf(rows?.[0], '/*')).toBe(NAVY);
    expect(lightColorOf(rows?.[1], 'removed')).toBe(NAVY);
    expect(lightColorOf(rows?.[2], 'added')).toBe(NAVY);
    expect(lightColorOf(rows?.[3], '*/')).toBe(NAVY);
  });

  it('keeps every token readable on its row in light and dark mode', async () => {
    // Comments in the GitHub themes are below 4.5:1 on the diff rows.
    const hunks = parsePatch(
      '@@ -1,4 +1,4 @@ class A {\n // a comment\n-const s = `template`; // x\n+const s = /re+/g.test("str"); // y\n export default 42;',
    );
    const [rows] = (await highlighter.highlight('a.ts', hunks)) ?? [];

    expect(rows).toHaveLength(4);
    rows?.forEach((tokens, i) => {
      const type = hunks[0].rows[i].type;
      expect(tokens).toBeDefined();
      for (const token of tokens ?? []) {
        for (const scheme of ['light', 'dark'] as const) {
          expect(
            contrastRatio(token[scheme], rowPalette[type][scheme].bg),
          ).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
      }
    });
    // GitHub Light's comment gray passes on white but not on the removed
    // row, where it falls back to the row's text color.
    expect(lightColorOf(rows?.[0], 'a comment')).toBe('#6a737d');
    expect(lightColorOf(rows?.[1], '// x')).toBe(rowPalette.removed.light.fg);
  });

  it('uses the hunk header context as preceding source', async () => {
    // The header shows an earlier line that opened a template literal, so
    // the hunk's first line is still inside the string.
    const hunks = parsePatch(
      '@@ -10,2 +10,2 @@ const sql = `\n   select 1\n-  `;\n+  `.trim();',
    );
    const [rows] = (await probe.highlight('a.ts', hunks)) ?? [];
    const [plain] =
      (await probe.highlight(
        'a.ts',
        parsePatch('@@ -10,2 +10,2 @@\n   select 1\n-  `;\n+  `.trim();'),
      )) ?? [];

    expect(lightColorOf(rows?.[0], 'select')).toBe(MAROON);
    expect(lightColorOf(plain?.[0], 'select')).not.toBe(MAROON);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const hunks = parsePatch('@@ -1 +1 @@\n-a\n+b');
    expect(
      await highlighter.highlight('a.ts', hunks, { signal: controller.signal }),
    ).toBeNull();
  });

  it('streams large hunks in windows that continue each other', async () => {
    // A 250-line comment: rows past the first window must still read as
    // comment, which only works if each window continues the last one's state.
    const body = Array.from({ length: 248 }, (_, i) => `+ * line ${i}`);
    const hunks = parsePatch(
      ['@@ -0,0 +1,250 @@', '+/*', ...body, '+ */'].join('\n'),
    );
    const windows: [number, number, number][] = [];
    const result = await probe.highlight('a.ts', hunks, {
      onRows: (hunk, first, tokens) =>
        windows.push([hunk, first, tokens.length]),
    });

    expect(windows).toEqual([
      [0, 0, 100],
      [0, 100, 100],
      [0, 200, 50],
    ]);
    expect(result?.[0]).toHaveLength(250);
    expect(lightColorOf(result?.[0]?.[150], 'line')).toBe(NAVY);
    expect(lightColorOf(result?.[0]?.[249], '*/')).toBe(NAVY);
  });

  it('stops between windows when aborted', async () => {
    const controller = new AbortController();
    const body = Array.from({ length: 300 }, (_, i) => `+x${i}();`);
    const hunks = parsePatch(['@@ -0,0 +1,300 @@', ...body].join('\n'));
    const seen: number[] = [];
    const result = await highlighter.highlight('a.ts', hunks, {
      signal: controller.signal,
      onRows: (_hunk, first) => {
        seen.push(first);
        controller.abort();
      },
    });

    expect(result).toBeNull();
    expect(seen).toEqual([0]);
  });

  it('does not tokenize rows whose render was aborted while queued', async () => {
    const controller = new AbortController();
    const [hunk] = parsePatch('@@ -1 +1 @@\n-a\n+b');
    const preprocess = vi.fn();
    const render = (signal?: AbortSignal) =>
      highlighter.renderRows('a.ts', hunk.rows, [{ preprocess }], { signal });

    const pending = render(controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow();
    expect(preprocess).not.toHaveBeenCalled();

    await render();
    expect(preprocess).toHaveBeenCalledOnce();
  });

  it('keeps markup in source as text', async () => {
    const source = '<script>alert("x")</script>';
    const [rows] =
      (await highlighter.highlight(
        'a.html',
        parsePatch(`@@ -0,0 +1 @@\n+${source}`),
      )) ?? [];
    expect(text(rows?.[0])).toBe(source);
  });
});

describe('createDiffHighlighter with a VS Code theme', () => {
  it('reads token colors from a VS Code color theme', async () => {
    // JSON imports widen `"type": "dark"` to string.
    const theme = vscodeTheme as ThemeRegistration;
    const highlighter = await createDiffHighlighter({
      light: theme,
      dark: theme,
    });
    const [rows] =
      (await highlighter.highlight(
        'a.ts',
        parsePatch('@@ -1 +1 @@\n-return "old";\n+return "new";'),
      )) ?? [];
    const keyword = rows?.[1]?.find((t) => t.content === 'return');
    const string = rows?.[1]?.find((t) => t.content.includes('new'));

    // Passes 4.5:1 on the dark added row, so it's kept as is.
    expect(keyword?.dark).toBe('#c586c0');
    expect(string?.dark).toBe('#ce9178');
  });
});
