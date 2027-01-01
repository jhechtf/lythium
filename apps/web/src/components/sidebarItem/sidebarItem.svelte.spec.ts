import type { ComponentProps } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import { token } from '#lib/testing/token.ts';
import SidebarItem from './sidebarItem.svelte';

const statuses = ['reviewed', 'current', 'pending'] as const;
const themes = ['light', 'dark'] as const;

/** Render, then force the inherited `color-scheme` on the render container. */
function renderIn(
  scheme: (typeof themes)[number],
  props: ComponentProps<typeof SidebarItem>,
) {
  const result = render(SidebarItem, props);
  const items = document.querySelectorAll('.sidebar-item');
  const container = items[items.length - 1].parentElement as HTMLElement;
  container.style.colorScheme = scheme;
  container.dataset.scheme = scheme;
  return result;
}

describe('SidebarItem', () => {
  for (const status of statuses) {
    for (const theme of themes) {
      it(`renders ${status} / ${theme} with an accessible name and status`, async () => {
        renderIn(theme, { status, label: 'Backend', count: 3 });
        const name = `Backend ${status[0].toUpperCase()}${status.slice(1)} 3`;
        const btn = page.getByRole('button', { name });
        await expect.element(btn).toBeInTheDocument();
        await expect.element(btn).toHaveAttribute('type', 'button');
        if (status === 'current') {
          await expect.element(btn).toHaveAttribute('aria-current', 'true');
        } else {
          await expect.element(btn).not.toHaveAttribute('aria-current');
        }
      });
    }
  }

  it('keeps a reviewed current group current, with the reviewed check', async () => {
    render(SidebarItem, {
      status: 'current',
      reviewed: true,
      label: 'Backend',
      count: 2,
    });
    const btn = page.getByRole('button', {
      name: 'Backend Current, reviewed 2',
    });
    await expect.element(btn).toHaveAttribute('aria-current', 'true');
    await expect.element(btn).toHaveAttribute('data-status', 'current');
    expect(document.querySelector('.sidebar-item__check')).not.toBeNull();
    expect(document.querySelector('svg.sidebar-item__icon')).toBeNull();
  });

  it('renders a count of 0', async () => {
    render(SidebarItem, { label: 'Empty', count: 0 });
    await expect
      .element(page.getByRole('button', { name: 'Empty Pending 0' }))
      .toBeInTheDocument();
  });

  it('activates on click and via keyboard', async () => {
    const onclick = vi.fn();
    render(SidebarItem, { label: 'Backend', count: 1, onclick });
    await page.getByRole('button').click();
    expect(onclick).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{Enter}');
    expect(onclick).toHaveBeenCalledTimes(2);
    await userEvent.keyboard(' ');
    expect(onclick).toHaveBeenCalledTimes(3);
  });

  it('shows a visible focus ring on keyboard focus', async () => {
    render(SidebarItem, { label: 'Backend', count: 1 });
    await userEvent.tab();
    const el = page.getByRole('button').element();
    expect(document.activeElement).toBe(el);
    const style = getComputedStyle(el);
    expect(style.outlineStyle).toBe('solid');
    expect(Number.parseFloat(style.outlineWidth)).toBeGreaterThan(0);
  });

  it('applies the Figma colors for current from the inherited scheme', async () => {
    renderIn('light', { status: 'current', label: 'Backend', count: 3 });
    renderIn('dark', { status: 'current', label: 'Dark', count: 3 });
    const light = document.querySelector(
      '[data-scheme="light"] .sidebar-item',
    ) as HTMLElement;
    const l = getComputedStyle(light);
    expect(l.backgroundColor).toBe('rgb(239, 246, 255)');
    expect(l.borderTopColor).toBe(token('light', '--color-card-border-token'));
    expect(l.color).toBe(token('light', '--color-link-token'));
    expect(l.borderRadius).toBe('8px');

    const dark = document.querySelector(
      '[data-scheme="dark"] .sidebar-item',
    ) as HTMLElement;
    const d = getComputedStyle(dark);
    expect(d.backgroundColor).toBe('rgb(31, 41, 55)');
    expect(d.color).toBe(token('dark', '--color-link-token'));
    const badge = dark.querySelector('.badge') as HTMLElement;
    expect(getComputedStyle(badge).backgroundColor).toBe('rgb(33, 136, 255)');
  });

  it('colors the single current icon from the inherited scheme, not the OS', async () => {
    renderIn('light', { status: 'current', label: 'A', count: 1 });
    renderIn('dark', { status: 'current', label: 'B', count: 1 });
    const colors = (scheme: string) => {
      const svg = document.querySelector(
        `[data-scheme="${scheme}"] svg.sidebar-item__icon`,
      ) as SVGElement;
      return {
        stroke: getComputedStyle(svg.querySelector('rect') as Element).stroke,
        fill: getComputedStyle(svg.querySelector('circle') as Element).fill,
        hidden: svg.getAttribute('aria-hidden'),
      };
    };
    expect(colors('light')).toEqual({
      stroke: 'rgb(37, 99, 235)',
      fill: 'rgb(37, 99, 235)',
      hidden: 'true',
    });
    expect(colors('dark')).toEqual({
      stroke: 'rgb(33, 136, 255)',
      fill: 'rgb(33, 136, 255)',
      hidden: 'true',
    });
    expect(document.querySelectorAll('img')).toHaveLength(0);
  });

  it('truncates a long label without wrapping the count', async () => {
    render(SidebarItem, {
      label:
        'A very long review group name that cannot possibly fit on one line',
      count: 128,
      class: 'w-56',
    });
    const label = document.querySelector('.sidebar-item__label') as HTMLElement;
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    const badge = document.querySelector('.badge') as HTMLElement;
    expect(badge.getBoundingClientRect().height).toBeLessThan(24);
  });
});
