/**
 * WCAG 2 contrast helpers for checking syntax token colors against the diff
 * row they sit on.
 */

/** WCAG AA for normal-size text. */
export const MIN_CONTRAST = 4.5;

type Rgba = [r: number, g: number, b: number, a: number];

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Whether `value` is a `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` color. */
export function isHexColor(value: string | undefined): value is string {
  return value !== undefined && HEX.test(value);
}

function parseHex(hex: string): Rgba {
  let digits = hex.slice(1);
  if (digits.length <= 4) {
    digits = [...digits].map((d) => d + d).join('');
  }
  const channel = (i: number) => Number.parseInt(digits.slice(i, i + 2), 16);
  return [
    channel(0),
    channel(2),
    channel(4),
    digits.length === 8 ? channel(6) / 255 : 1,
  ];
}

function luminance([r, g, b]: Rgba): number {
  const linear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * Contrast ratio between a foreground and an opaque background, both hex. A
 * translucent foreground is first composited over the background, which is
 * what the browser paints.
 */
export function contrastRatio(foreground: string, background: string): number {
  const bg = parseHex(background);
  const [r, g, b, a] = parseHex(foreground);
  const fg: Rgba = [
    r * a + bg[0] * (1 - a),
    g * a + bg[1] * (1 - a),
    b * a + bg[2] * (1 - a),
    1,
  ];
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
