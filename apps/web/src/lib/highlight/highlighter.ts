/**
 * Shiki-based syntax highlighting for diff hunks. This module pulls in Shiki,
 * so load it with a dynamic `import()` only once a file is shown.
 */
import {
  createHighlighterCore,
  type GrammarState,
  type HighlighterCore,
  type ShikiTransformer,
  type ThemedTokenWithVariants,
  type ThemeInput,
  type ThemeRegistrationAny,
} from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguagesInfo } from 'shiki/langs';
import type { DiffHunk, DiffRow } from '#lib/review/patch.ts';
import { type ColorScheme, rowPalette } from './palette.ts';
import { type SyntaxThemes, syntaxThemes } from './themes.ts';
import { type DiffToken, type HunkTokens, readableColor } from './tokens.ts';

// FontStyle flags from Shiki.
const ITALIC = 1;
const BOLD = 2;
const UNDERLINE = 4;

/** Lines longer than this (usually minified code) stay plain. */
const MAX_LINE_LENGTH = 1000;

const languages = new Map<string, (typeof bundledLanguagesInfo)[number]>();
for (const info of bundledLanguagesInfo) {
  languages.set(info.id, info);
  for (const alias of info.aliases ?? []) languages.set(alias, info);
}

/** File extensions and names whose language id isn't the extension itself. */
const byName: Record<string, string> = {
  h: 'c',
  hh: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  svg: 'xml',
  ex: 'elixir',
  exs: 'elixir',
  pl: 'perl',
  pm: 'perl',
  dockerfile: 'docker',
  makefile: 'make',
  'cmakelists.txt': 'cmake',
  '.env': 'dotenv',
};

/**
 * The Shiki language id for a file path, or null when there is no grammar
 * for it.
 */
export function languageForFile(path: string): string | null {
  const name = (path.split('/').pop() ?? '').toLowerCase();
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1) : '';
  const id =
    byName[name] ??
    (name.startsWith('.env.') ? 'dotenv' : undefined) ??
    (name.startsWith('dockerfile.') ? 'docker' : undefined) ??
    byName[extension] ??
    extension;
  return languages.get(id)?.id ?? null;
}

async function resolveTheme(
  input: ThemeInput,
  name: string,
): Promise<ThemeRegistrationAny> {
  const loaded = await (typeof input === 'function' ? input() : input);
  const theme = 'default' in loaded ? loaded.default : loaded;
  // Our own names, so two themes that share a name (or have none) can't
  // replace each other.
  return { ...theme, name };
}

/** The text after the second `@@`, which GitHub fills with an earlier line. */
function hunkContext(header: string): string | undefined {
  return /^@@[^@]*@@ ?(.*)$/.exec(header)?.[1] || undefined;
}

function fontFlags(
  light: number | undefined,
  dark: number | undefined,
): Pick<DiffToken, 'italic' | 'bold' | 'underline'> {
  // CSS can't switch font style by color scheme, so only apply a style
  // both themes agree on.
  const both = (light ?? 0) & (dark ?? 0);
  return {
    ...(both & ITALIC && { italic: true }),
    ...(both & BOLD && { bold: true }),
    ...(both & UNDERLINE && { underline: true }),
  };
}

export type DiffHighlighter = {
  /**
   * Highlight the hunks of one file. Resolves to null when the file has no
   * grammar or its grammar fails to load, or when `signal` aborts. Each hunk
   * is tokenized on its own, old and new sides separately, so a hunk that
   * starts inside a multiline string or comment is best effort.
   *
   * Rows are tokenized a window at a time, yielding to the browser about
   * every 30ms. `onRows` receives each window as soon as it is ready, so
   * callers can show tokens progressively instead of in one large update.
   */
  highlight(
    filename: string,
    hunks: DiffHunk[],
    options?: HighlightOptions,
  ): Promise<HunkTokens[] | null>;
  /**
   * Proof of concept: rows as Shiki HTML, the only output Shiki runs
   * `transformers` on. All rows are tokenized as one text (null as an empty
   * line) and colors aren't contrast-checked, unlike `highlight`. Files
   * without a grammar come out as plain text. Rejects when `signal` aborts
   * before tokenizing starts.
   */
  renderRows(
    filename: string,
    rows: readonly (DiffRow | null)[],
    transformers: ShikiTransformer[],
    options?: Pick<HighlightOptions, 'signal'>,
  ): Promise<string>;
};

export type HighlightOptions = {
  signal?: AbortSignal;
  /** Called with `tokens` for `hunks[hunk].rows[firstRow...]`. */
  onRows?: (hunk: number, firstRow: number, tokens: HunkTokens) => void;
};

/** Rows tokenized and handed to `onRows` at a time. */
const WINDOW_ROWS = 100;

/**
 * Milliseconds of tokenizing before yielding to the browser. Windows
 * finished within one slice reach the page in a single update, so a long
 * file isn't laid out once per window.
 */
const SLICE_MS = 30;

/** Where one side (old or new) of a hunk left off. */
type Side = {
  state: GrammarState | undefined;
  /** Preceding source, used until there is a state to continue from. */
  context: string | undefined;
};

const yieldToBrowser = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function createDiffHighlighter(
  themes: SyntaxThemes = syntaxThemes,
): Promise<DiffHighlighter> {
  const [light, dark] = await Promise.all([
    resolveTheme(themes.light, 'lythium-light'),
    resolveTheme(themes.dark, 'lythium-dark'),
  ]);
  const shiki: HighlighterCore = await createHighlighterCore({
    themes: [light, dark],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  });

  const loading = new Map<string, Promise<boolean>>();
  const load = (id: string): Promise<boolean> => {
    let pending = loading.get(id);
    if (!pending) {
      const info = languages.get(id);
      pending = info
        ? shiki.loadLanguage(info.import).then(
            () => true,
            () => {
              // Let a later file retry, e.g. after a dropped connection.
              loading.delete(id);
              return false;
            },
          )
        : Promise.resolve(false);
      loading.set(id, pending);
    }
    return pending;
  };

  /** Tokenize the next lines of one side, continuing where it left off. */
  const tokenizeSide = (
    lines: string[],
    lang: string,
    side: Side,
  ): ThemedTokenWithVariants[][] => {
    if (lines.length === 0) return [];
    const tokens = shiki.codeToTokensWithThemes(lines.join('\n'), {
      lang,
      themes: { light: 'lythium-light', dark: 'lythium-dark' },
      tokenizeMaxLineLength: MAX_LINE_LENGTH,
      ...(side.state
        ? { grammarState: side.state }
        : { grammarContextCode: side.context }),
    });
    side.state = shiki.getLastGrammarState(tokens);
    return tokens;
  };

  const toDiffTokens = (
    line: ThemedTokenWithVariants[] | undefined,
    row: DiffRow,
  ): DiffToken[] | undefined => {
    // Joining rows with '\n' turns a row ending in '\r' into a CRLF, which
    // Shiki drops. Any row whose tokens don't spell its text stays plain.
    if (!line || line.map((token) => token.content).join('') !== row.code) {
      return undefined;
    }
    const colors = rowPalette[row.type];
    const pick = (token: ThemedTokenWithVariants, scheme: ColorScheme) =>
      readableColor(token.variants[scheme]?.color, colors[scheme]);
    return line.map((token) => ({
      content: token.content,
      light: pick(token, 'light'),
      dark: pick(token, 'dark'),
      ...fontFlags(
        token.variants.light?.fontStyle,
        token.variants.dark?.fontStyle,
      ),
    }));
  };

  const highlightRows = (
    rows: DiffRow[],
    lang: string,
    oldSide: Side,
    newSide: Side,
    readsOld: boolean,
  ): HunkTokens => {
    // Removed rows read as the old file, added rows as the new one; context
    // rows are in both and take their tokens from the new side, so a hunk
    // without removed rows never needs the old side.
    const oldTokens = readsOld
      ? tokenizeSide(
          rows.filter((row) => row.type !== 'added').map((row) => row.code),
          lang,
          oldSide,
        )
      : [];
    const newTokens = tokenizeSide(
      rows.filter((row) => row.type !== 'removed').map((row) => row.code),
      lang,
      newSide,
    );
    let oldIndex = 0;
    let newIndex = 0;
    return rows.map((row) => {
      if (row.type === 'removed') {
        return toDiffTokens(oldTokens[oldIndex++], row);
      }
      if (row.type === 'context') oldIndex++;
      return toDiffTokens(newTokens[newIndex++], row);
    });
  };

  return {
    async renderRows(filename, rows, transformers, { signal } = {}) {
      const lang = languageForFile(filename);
      const known = lang !== null && (await load(lang));
      // One task per hunk, or every mounted hunk tokenizes in one long task.
      await yieldToBrowser();
      signal?.throwIfAborted();
      const html = shiki.codeToHtml(
        rows.map((row) => row?.code ?? '').join('\n'),
        {
          lang: lang && known ? lang : 'text',
          themes: { light: 'lythium-light', dark: 'lythium-dark' },
          defaultColor: 'light-dark()',
          tokenizeMaxLineLength: MAX_LINE_LENGTH,
          transformers: [
            {
              name: 'lythium:row-text',
              // As in `toDiffTokens`: a row Shiki changed is shown plain instead.
              tokens: (lines) =>
                lines.map((line, index) => {
                  const code = rows[index]?.code ?? '';
                  return line.map((token) => token.content).join('') === code
                    ? line
                    : [{ content: code, offset: line[0]?.offset ?? 0 }];
                }),
            },
            ...transformers,
          ],
        },
      );
      // The HTML parser would turn a raw carriage return into a line break.
      return html.replaceAll('\r', '&#xD;');
    },
    async highlight(filename, hunks, { signal, onRows } = {}) {
      const lang = languageForFile(filename);
      if (!lang || !(await load(lang)) || signal?.aborted) return null;

      const result: HunkTokens[] = [];
      let sliceStart = performance.now();
      for (const [index, hunk] of hunks.entries()) {
        const context = hunkContext(hunk.header);
        const oldSide: Side = { state: undefined, context };
        const newSide: Side = { state: undefined, context };
        const readsOld = hunk.rows.some((row) => row.type === 'removed');
        const tokens: HunkTokens = [];
        for (let first = 0; first < hunk.rows.length; first += WINDOW_ROWS) {
          const rows = hunk.rows.slice(first, first + WINDOW_ROWS);
          let window: HunkTokens;
          try {
            window = highlightRows(rows, lang, oldSide, newSide, readsOld);
          } catch {
            // Leave these rows plain and start the rest of the hunk afresh.
            window = rows.map(() => undefined);
            for (const side of [oldSide, newSide]) {
              side.state = undefined;
              side.context = undefined;
            }
          }
          tokens.push(...window);
          onRows?.(index, first, window);
          if (performance.now() - sliceStart >= SLICE_MS) {
            await yieldToBrowser();
            sliceStart = performance.now();
          }
          if (signal?.aborted) return null;
        }
        result.push(tokens);
      }
      return result;
    },
  };
}

let shared: Promise<DiffHighlighter> | undefined;

/** The page-wide highlighter, created on first use with `syntaxThemes`. */
export function getDiffHighlighter(): Promise<DiffHighlighter> {
  shared ??= createDiffHighlighter().catch((error) => {
    shared = undefined;
    throw error;
  });
  return shared;
}
