import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import allowed from './hardCodedStyles.allowed.json' with { type: 'json' };

/**
 * Keeps new hard-coded colors, font sizes, weights and radii out of components.
 * `hardCodedStyles.allowed.json` holds how many each file had when this check
 * was added; those counts should only go down.
 */
const SRC = resolve(import.meta.dirname, '..');

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(\s*[\d.]/gi;
const LENGTH = /(?<![\w.-])(?:\d*\.)?\d+(?:px|rem|em)\b/;
const DECLARATION =
  /(?<![\w-])(font-size|font-weight|border(?:-[a-z]+)*-radius)\s*:\s*([^;{}]+)/g;
const ARBITRARY_CLASS =
  /(?<![\w-])(?:text|bg|border|rounded|font|fill|stroke|outline|ring)(?:-[a-z]+)*-\[(?:#|\d|rgb|hsl|oklch)[^\]]*\]/g;
/** `style="…"` and `style:prop="…"` attributes. */
const INLINE_STYLE =
  /(?<![\w-])style(?::([\w-]+)(?:\|important)?)?=(["'])([\s\S]*?)\2/g;

/** The hard-coded values in a component's markup, inline styles and `<style>` block. */
function hardCodedValues(source: string): string[] {
  const start = source.indexOf('<style');
  const markup = start < 0 ? source : source.slice(0, start);
  const inline = [...markup.matchAll(INLINE_STYLE)].map(
    ([, property, , value]) =>
      property ? `${property}: ${value};` : `${value};`,
  );
  const css = [start < 0 ? '' : source.slice(start), ...inline]
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

  const found = [
    ...markup.matchAll(ARBITRARY_CLASS),
    ...css.matchAll(COLOR),
  ].map((match) => match[0]);
  for (const [, property, value] of css.matchAll(DECLARATION)) {
    // Fully round corners have no theme variable.
    if (/^9{3,}px$/.test(value.trim())) continue;
    const hard =
      property === 'font-weight'
        ? /^(?:\d|bold)/.test(value)
        : LENGTH.test(value);
    if (hard) found.push(`${property}: ${value.trim()}`);
  }
  return found;
}

describe('hard-coded styles', () => {
  it('finds raw values and ignores theme variables', () => {
    const source = `
      <p class="text-[11px] bg-[#fff] text-sm grid-cols-[1fr_2fr]">#123</p>
      <b style="color: #000" style:font-size="12px">b</b>
      <i style="color: var(--color-muted-token)" style:width="12px">i</i>
      <style>
        /* #abcdef */
        .a { color: #fff; font-size: 13px; font-weight: 600; border-radius: 3px; }
        .b { background: rgb(0 0 0 / 0.5); border-radius: 9999px; }
        .c { color: var(--color-muted-token); font-size: var(--text-xs); }
        .d { color: rgb(from currentColor r g b / 0.3); border-radius: 50%; }
      </style>`;
    expect(hardCodedValues(source)).toEqual([
      'text-[11px]',
      'bg-[#fff]',
      '#fff',
      'rgb(0',
      '#000',
      'font-size: 13px',
      'font-weight: 600',
      'border-radius: 3px',
      'font-size: 12px',
    ]);
  });

  it('does not add any to components', () => {
    const counts: Record<string, number> = {};
    const details: string[] = [];
    const limits: Record<string, number> = allowed;
    const files = globSync('**/*.svelte', { cwd: SRC })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => !/\.(stories|fixture)\.svelte$/.test(file))
      .sort();

    for (const file of files) {
      const values = hardCodedValues(readFileSync(resolve(SRC, file), 'utf8'));
      if (values.length > 0) counts[file] = values.length;
      if (values.length > (limits[file] ?? 0)) {
        details.push(`${file}: ${values.join(', ')}`);
      }
    }

    expect(
      counts,
      `Hard-coded style values changed.
If a count went up, use a theme variable, or add a token to src/app.css if none fits.
If a count went down, lower it in src/lib/hardCodedStyles.allowed.json.
${details.join('\n')}`,
    ).toEqual(allowed);
  });
});
