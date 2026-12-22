import { contrastRatio, isHexColor, MIN_CONTRAST } from './contrast.ts';
import type { RowColors } from './palette.ts';

/** One run of same-styled text in a highlighted diff row. */
export type DiffToken = {
  /** Source text, rendered as text (never as HTML). */
  content: string;
  /** Text color in light mode: a hex color readable on the row. */
  light: string;
  /** Text color in dark mode: a hex color readable on the row. */
  dark: string;
  italic?: boolean;
  bold?: boolean;
  underline?: boolean;
};

/**
 * Highlighted rows, parallel to `parsePatch` output: one entry per hunk, one
 * per row in it. `undefined` leaves that row as plain text.
 */
export type HunkTokens = (DiffToken[] | undefined)[];

/**
 * `color` if it is a hex color with at least 4.5:1 contrast on the row's
 * background, otherwise the row's own text color.
 */
export function readableColor(
  color: string | undefined,
  row: RowColors,
): string {
  return isHexColor(color) && contrastRatio(color, row.bg) >= MIN_CONTRAST
    ? color.toLowerCase()
    : row.fg;
}
