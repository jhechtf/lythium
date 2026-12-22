import type { ThemeInput } from 'shiki/core';

/**
 * The syntax themes used for diffs: one for light mode and one for dark. This
 * is the only place they are chosen.
 *
 * Each entry is anything Shiki accepts as a theme: a bundled theme module, or
 * a TextMate theme object such as a VS Code color theme's JSON (`tokenColors`
 * are read; editor UI `colors` are ignored). Keep entries as lazy imports so
 * the theme JSON is only downloaded once a diff is highlighted.
 *
 * Token colors that don't reach 4.5:1 against a diff row's background are
 * replaced with that row's text color, so any theme stays readable.
 */
export type SyntaxThemes = { light: ThemeInput; dark: ThemeInput };

export const syntaxThemes: SyntaxThemes = {
  light: () => import('shiki/themes/github-light.mjs'),
  dark: () => import('shiki/themes/github-dark.mjs'),
};
