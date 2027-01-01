import type { ComponentProps } from 'svelte';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import { token } from '#lib/testing/token.ts';
import ProgressIndicator from './progressIndicator.svelte';

const themes = ['light', 'dark'] as const;

/** Render, then force the inherited `color-scheme` on the render container. */
async function renderIn(
  scheme: (typeof themes)[number],
  props: ComponentProps<typeof ProgressIndicator>,
) {
  const result = await render(ProgressIndicator, props);
  const items = document.querySelectorAll('.progress-indicator');
  const root = items[items.length - 1] as HTMLElement;
  const container = root.parentElement as HTMLElement;
  container.style.colorScheme = scheme;
  container.dataset.scheme = scheme;
  return { rerender: result.rerender, root };
}

function parts(root: HTMLElement) {
  return {
    text: root.querySelector('.progress-indicator__text') as HTMLElement,
    track: root.querySelector('.progress-indicator__track') as HTMLElement,
    fill: root.querySelector('.progress-indicator__fill') as HTMLElement,
  };
}

function fillWidth(root: HTMLElement) {
  return parts(root).fill.getBoundingClientRect().width;
}

describe('ProgressIndicator', () => {
  it.each([
    [0, 7, 0],
    [3, 7, (42 * 3) / 7],
    [7, 7, 42],
    [0, 0, 0],
  ])(
    'renders %i of %i with a count-driven fill',
    async (reviewed, total, width) => {
      const { root } = await renderIn('light', { reviewed, total });
      await expect
        .element(page.getByText(`${reviewed} of ${total} groups reviewed`))
        .toBeVisible();
      expect(fillWidth(root)).toBeCloseTo(width, 1);
      expect(parts(root).fill.style.width).not.toContain('NaN');
    },
  );

  it('updates the text and fill reactively when counts change', async () => {
    const { root, rerender } = await renderIn('light', {
      reviewed: 0,
      total: 7,
    });
    expect(fillWidth(root)).toBe(0);
    await rerender({ reviewed: 3 });
    await expect
      .element(page.getByText('3 of 7 groups reviewed'))
      .toBeVisible();
    expect(fillWidth(root)).toBeCloseTo(18, 1);
    await rerender({ reviewed: 7 });
    await expect
      .element(page.getByText('7 of 7 groups reviewed'))
      .toBeVisible();
    expect(fillWidth(root)).toBeCloseTo(42, 1);
    await rerender({ reviewed: 0, total: 0 });
    await expect
      .element(page.getByText('0 of 0 groups reviewed'))
      .toBeVisible();
    expect(fillWidth(root)).toBe(0);
  });

  it('clamps out-of-range counts so text and bar stay consistent', async () => {
    const { root, rerender } = await renderIn('light', {
      reviewed: 9,
      total: 7,
    });
    await expect
      .element(page.getByText('7 of 7 groups reviewed'))
      .toBeVisible();
    expect(fillWidth(root)).toBeCloseTo(42, 1);
    await rerender({ reviewed: -2, total: Number.NaN });
    await expect
      .element(page.getByText('0 of 0 groups reviewed'))
      .toBeVisible();
    expect(fillWidth(root)).toBe(0);
    expect(parts(root).fill.style.width).toBe('0%');
  });

  it('exposes the count as text and hides the decorative bar', async () => {
    const { root } = await renderIn('light', { reviewed: 3, total: 7 });
    const { track } = parts(root);
    expect(track.getAttribute('aria-hidden')).toBe('true');
    expect(root.getAttribute('role')).toBeNull();
    expect(root.querySelector('[tabindex]')).toBeNull();
    await expect.element(page.getByRole('progressbar')).not.toBeInTheDocument();
  });

  it('matches the Figma geometry', async () => {
    const { root } = await renderIn('light', { reviewed: 3, total: 7 });
    const { text, track } = parts(root);
    const t = getComputedStyle(text);
    expect(t.fontSize).toBe('13px');
    expect(t.fontWeight).toBe('400');
    expect(getComputedStyle(root).columnGap).toBe('12px');
    const box = track.getBoundingClientRect();
    expect(box.width).toBe(42);
    expect(box.height).toBe(6);
    expect(getComputedStyle(track).borderRadius).toBe('3px');
    // The bar is vertically centered against the text.
    const tb = text.getBoundingClientRect();
    expect(
      Math.abs(tb.top + tb.height / 2 - (box.top + box.height / 2)),
    ).toBeLessThanOrEqual(1);
    // The gap sits between text and track.
    expect(box.left - tb.right).toBeCloseTo(12, 0);
  });

  it('applies the Figma colors from the inherited scheme', async () => {
    const light = (await renderIn('light', { reviewed: 3, total: 7 })).root;
    const dark = (await renderIn('dark', { reviewed: 3, total: 7 })).root;
    const colors = (root: HTMLElement) => {
      const { text, track, fill } = parts(root);
      return {
        text: getComputedStyle(text).color,
        track: getComputedStyle(track).backgroundColor,
        fill: getComputedStyle(fill).backgroundColor,
      };
    };
    expect(colors(light)).toEqual({
      text: token('light', '--color-muted-token'),
      track: token('light', '--color-card-border-token'),
      fill: 'rgb(34, 197, 94)',
    });
    expect(colors(dark)).toEqual({
      text: token('dark', '--color-muted-token'),
      track: token('dark', '--color-card-border-token'),
      fill: 'rgb(34, 197, 94)',
    });
  });
});
