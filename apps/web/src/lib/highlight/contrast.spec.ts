import { describe, expect, it } from 'vitest';
import { contrastRatio, isHexColor, MIN_CONTRAST } from './contrast.ts';
import { rowPalette } from './palette.ts';
import { readableColor } from './tokens.ts';

describe('contrastRatio', () => {
  it('matches the WCAG extremes', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#fff', '#fff')).toBeCloseTo(1, 5);
  });

  it('is symmetric for opaque colors', () => {
    expect(contrastRatio('#137333', '#e6f4ea')).toBeCloseTo(
      contrastRatio('#e6f4ea', '#137333'),
      5,
    );
  });

  it('composites translucent foregrounds over the background', () => {
    // Fully transparent black on white is white.
    expect(contrastRatio('#00000000', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#000000ff', '#ffffff')).toBeCloseTo(21, 5);
  });
});

describe('isHexColor', () => {
  it('accepts only hex colors', () => {
    expect(['#abc', '#abcd', '#aabbcc', '#aabbccdd'].every(isHexColor)).toBe(
      true,
    );
    expect(
      ['red', '#ab', 'url(x)', '#aabbcc;x:y', undefined].some(isHexColor),
    ).toBe(false);
  });
});

describe('rowPalette', () => {
  it('keeps every row text color readable on its own background', () => {
    for (const schemes of Object.values(rowPalette)) {
      for (const { fg, bg } of Object.values(schemes)) {
        expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
    }
  });
});

describe('readableColor', () => {
  const added = rowPalette.added.light;

  it('keeps a color that is readable on the row', () => {
    expect(readableColor('#000000', added)).toBe('#000000');
  });

  it('falls back to the row color when contrast is too low', () => {
    expect(readableColor('#e6f4ea', added)).toBe(added.fg);
  });

  it('falls back for anything that is not a hex color', () => {
    expect(readableColor('red', added)).toBe(added.fg);
    expect(readableColor(undefined, added)).toBe(added.fg);
  });
});
