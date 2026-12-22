import type { ComponentProps } from 'svelte';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import { rowPalette } from '#lib/highlight/palette.ts';
import DiffLine from './diffLine.svelte';

type Scheme = 'light' | 'dark';

/** Render inside an 800px container with the inherited `color-scheme` forced. */
async function renderIn(
  scheme: Scheme,
  props: ComponentProps<typeof DiffLine>,
) {
  const result = await render(DiffLine, props);
  const rows = document.querySelectorAll<HTMLElement>('.diff-line');
  const root = rows[rows.length - 1];
  const container = root.parentElement as HTMLElement;
  container.style.colorScheme = scheme;
  container.style.width = '800px';
  return { rerender: result.rerender, root };
}

function parts(root: HTMLElement) {
  const q = (sel: string) => root.querySelector(sel) as HTMLElement;
  return {
    gutter: q('.gutter'),
    oldNumber: q('.number.old'),
    newNumber: q('.number.new'),
    marker: q('.marker'),
    code: q('.code'),
  };
}

/** `#rrggbb` as the `rgb(r, g, b)` that computed styles report. */
const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

const sample = {
  added: '  if (!requirePermission(req, Permission.VIEW_METRICS)) {',
  removed: '  if (!req.user || !req.user.isAdmin) {',
  context: "  router.get('/metrics', async (req, res) => {",
} as const;

describe('DiffLine', () => {
  it.each([
    ['added', '+'],
    ['removed', '-'],
    ['context', ''],
  ] as const)('renders the %s marker', async (type, marker) => {
    const { root } = await renderIn('light', {
      type,
      oldNumber: 18,
      newNumber: 18,
      code: sample[type],
    });
    expect(root.dataset.type).toBe(type);
    expect(root).toHaveClass(type);
    expect(parts(root).marker.textContent).toBe(marker);
    await expect.element(page.getByText(sample[type].trim())).toBeVisible();
  });

  it('shows caller-supplied numbers, keeping 0 and leaving missing blank', async () => {
    const { root, rerender } = await renderIn('light', {
      type: 'removed',
      oldNumber: 18,
      code: sample.removed,
    });
    expect(parts(root).oldNumber.textContent).toBe('18');
    expect(parts(root).newNumber.textContent).toBe('');

    await rerender({ oldNumber: 0, newNumber: null });
    expect(parts(root).oldNumber.textContent).toBe('0');
    expect(parts(root).newNumber.textContent).toBe('');

    // Numbers are not derived from (or constrained by) the type.
    await rerender({ type: 'added', oldNumber: 7, newNumber: 0 });
    expect(parts(root).oldNumber.textContent).toBe('7');
    expect(parts(root).newNumber.textContent).toBe('0');
  });

  it('renders code as escaped text', async () => {
    const code = '<img src=x onerror="alert(1)"> &amp; <b>bold</b>';
    const { root } = await renderIn('light', { type: 'context', code });
    const { code: cell } = parts(root);
    expect(cell.textContent).toBe(code);
    expect(cell.querySelector('img, b')).toBeNull();
  });

  it('preserves leading whitespace and clips long lines without wrapping', async () => {
    const long = `    ${'x'.repeat(400)}`;
    const { root } = await renderIn('light', { type: 'context', code: long });
    const { code } = parts(root);
    expect(code.textContent).toBe(long);
    const style = getComputedStyle(code);
    expect(style.whiteSpace).toBe('pre');
    expect(style.overflowX).toBe('clip');
    expect(code.scrollWidth).toBeGreaterThan(code.clientWidth);
    // Still a single line: the row is no taller than a short one.
    const short = (
      await renderIn('light', { type: 'context', code: sample.context })
    ).root;
    expect(root.getBoundingClientRect().height).toBe(
      short.getBoundingClientRect().height,
    );
    expect(root.getBoundingClientRect().width).toBe(800);
  });

  it('matches the Figma geometry', async () => {
    const { root } = await renderIn('dark', {
      type: 'added',
      oldNumber: 18,
      newNumber: 18,
      code: sample.added,
    });
    const { gutter, oldNumber, newNumber, marker, code } = parts(root);
    const g = gutter.getBoundingClientRect();
    const o = oldNumber.getBoundingClientRect();
    const n = newNumber.getBoundingClientRect();
    const m = marker.getBoundingClientRect();
    const c = code.getBoundingClientRect();

    await document.fonts.ready;
    expect(root.getBoundingClientRect().height).toBe(17);
    expect(g.height).toBe(17);
    expect(g.width).toBe(76);
    expect(o.width).toBe(28);
    expect(n.width).toBe(28);
    expect(o.left - g.left).toBe(8);
    expect(n.left - o.right).toBe(4);
    expect(g.right - n.right).toBe(8);
    expect(getComputedStyle(oldNumber).textAlign).toBe('right');

    expect(m.width).toBe(24);
    expect(m.left).toBe(g.right);
    expect(getComputedStyle(marker).justifyContent).toBe('center');

    expect(c.left).toBe(m.right);
    expect(c.right).toBe(root.getBoundingClientRect().right);
    const cs = getComputedStyle(code);
    expect(cs.paddingLeft).toBe('4px');
    expect(cs.paddingRight).toBe('8px');

    expect(getComputedStyle(gutter).fontSize).toBe('12px');
    expect(getComputedStyle(marker).fontSize).toBe('13px');
    expect(cs.fontSize).toBe('13px');
    expect(cs.fontFamily).toContain('Geist Mono');
    expect(cs.fontFamily).toContain('monospace');
  });

  it.each([
    [
      'added',
      'light',
      'rgb(230, 244, 234)',
      'rgb(19, 115, 51)',
      'rgb(19, 115, 51)',
    ],
    [
      'added',
      'dark',
      'rgb(18, 45, 28)',
      'rgb(63, 185, 80)',
      'rgb(63, 185, 80)',
    ],
    [
      'removed',
      'light',
      'rgb(252, 232, 230)',
      'rgb(197, 34, 31)',
      'rgb(197, 34, 31)',
    ],
    [
      'removed',
      'dark',
      'rgb(58, 26, 26)',
      'rgb(248, 81, 73)',
      'rgb(248, 81, 73)',
    ],
    [
      'context',
      'light',
      'rgb(255, 255, 255)',
      'rgb(36, 41, 47)',
      'rgb(71, 85, 105)',
    ],
    [
      'context',
      'dark',
      'rgb(22, 27, 34)',
      'rgb(201, 209, 217)',
      'rgb(139, 148, 158)',
    ],
  ] as const)(
    'applies the %s/%s Figma colors',
    async (type, scheme, bg, fg, markerColor) => {
      const { root } = await renderIn(scheme, {
        type,
        oldNumber: 18,
        newNumber: 18,
        code: sample[type],
      });
      const { code, marker } = parts(root);
      expect(getComputedStyle(root).backgroundColor).toBe(bg);
      expect(getComputedStyle(code).color).toBe(fg);
      expect(getComputedStyle(marker).color).toBe(markerColor);
    },
  );

  it.each([
    ['light', 'rgb(241, 245, 249)', 'rgb(148, 163, 184)', 'rgb(241, 245, 249)'],
    ['dark', 'rgb(15, 17, 21)', 'rgb(72, 79, 88)', 'rgb(33, 38, 45)'],
  ] as const)('styles the %s gutter', async (scheme, bg, fg, border) => {
    const { root } = await renderIn(scheme, {
      type: 'context',
      oldNumber: 18,
      newNumber: 18,
      code: sample.context,
    });
    const g = getComputedStyle(parts(root).gutter);
    expect(g.backgroundColor).toBe(bg);
    expect(g.color).toBe(fg);
    expect(g.borderTopWidth).toBe('1px');
    expect(g.borderTopColor).toBe(border);
    expect(g.boxSizing).toBe('border-box');
  });

  it('renders tokens as escaped text in their colors', async () => {
    const tokens = [
      { content: '  <b>', light: '#000080', dark: '#ffd700' },
      { content: 'x', light: '#800000', dark: '#87ceeb', italic: true },
      { content: '</b>', light: '#000080', dark: '#ffd700', bold: true },
    ];
    const { root } = await renderIn('light', {
      type: 'added',
      code: '  <b>x</b>',
      tokens,
    });
    const { code } = parts(root);
    const spans = [...code.querySelectorAll<HTMLElement>('.token')];

    expect(code.textContent).toBe('  <b>x</b>');
    expect(code.querySelector('b')).toBeNull();
    expect(spans.map((s) => getComputedStyle(s).color)).toEqual([
      'rgb(0, 0, 128)',
      'rgb(128, 0, 0)',
      'rgb(0, 0, 128)',
    ]);
    expect(getComputedStyle(spans[1]).fontStyle).toBe('italic');
    expect(Number(getComputedStyle(spans[2]).fontWeight)).toBeGreaterThan(400);

    (root.parentElement as HTMLElement).style.colorScheme = 'dark';
    expect(getComputedStyle(spans[0]).color).toBe('rgb(255, 215, 0)');
  });

  it('keeps the row height and numbers when tokens arrive', async () => {
    const { root, rerender } = await renderIn('light', {
      type: 'removed',
      oldNumber: 18,
      code: sample.removed,
    });
    const height = root.getBoundingClientRect().height;

    await rerender({
      tokens: [{ content: sample.removed, light: '#000000', dark: '#ffffff' }],
    });
    expect(parts(root).code.querySelectorAll('.token')).toHaveLength(1);
    expect(root.getBoundingClientRect().height).toBe(height);
    expect(parts(root).oldNumber.textContent).toBe('18');
    expect(parts(root).newNumber.textContent).toBe('');
  });

  it.each(
    (['added', 'removed', 'context'] as const).flatMap((type) =>
      (['light', 'dark'] as const).map((scheme) => [type, scheme] as const),
    ),
  )('matches rowPalette for %s/%s', async (type, scheme) => {
    const { root } = await renderIn(scheme, { type, code: sample[type] });
    const { bg, fg } = rowPalette[type][scheme];
    expect(getComputedStyle(root).backgroundColor).toBe(rgb(bg));
    expect(getComputedStyle(parts(root).code).color).toBe(rgb(fg));
  });

  it.each([
    ['old', 18, null],
    ['new', null, 21],
  ] as const)(
    'shows only the %s number for one side',
    async (side, oldN, newN) => {
      const { root } = await renderIn('light', {
        type: 'context',
        oldNumber: 18,
        newNumber: 21,
        code: sample.context,
        side,
      });
      const { gutter, oldNumber, newNumber, marker } = parts(root);
      expect(oldNumber?.textContent ?? null).toBe(oldN === null ? null : '18');
      expect(newNumber?.textContent ?? null).toBe(newN === null ? null : '21');
      const g = gutter.getBoundingClientRect();
      expect(g.width).toBe(44);
      expect(marker.getBoundingClientRect().left).toBe(g.right);
    },
  );

  it('merges a custom class', async () => {
    const { root } = await renderIn('light', {
      type: 'context',
      code: sample.context,
      class: 'custom-row',
    });
    expect(root).toHaveClass('diff-line');
    expect(root).toHaveClass('custom-row');
  });
});
