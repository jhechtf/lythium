import type { DiffLineType } from '#components/diffLine/diffLine.svelte';

export type ColorScheme = 'light' | 'dark';

export type RowColors = {
  /** Row background. */
  bg: string;
  /** Plain-text color, also the fallback for unreadable token colors. */
  fg: string;
};

/**
 * Row colors of `<DiffLine>` per type and scheme. They must match the
 * `--diff-line-bg` / `--diff-line-fg` values in `diffLine.svelte`;
 * `diffLine.svelte.spec.ts` checks that they do.
 */
export const rowPalette: Record<
  DiffLineType,
  Record<ColorScheme, RowColors>
> = {
  context: {
    light: { bg: '#ffffff', fg: '#24292f' },
    dark: { bg: '#161b22', fg: '#c9d1d9' },
  },
  added: {
    light: { bg: '#e6f4ea', fg: '#137333' },
    dark: { bg: '#122d1c', fg: '#3fb950' },
  },
  removed: {
    light: { bg: '#fce8e6', fg: '#c5221f' },
    dark: { bg: '#3a1a1a', fg: '#f85149' },
  },
};
