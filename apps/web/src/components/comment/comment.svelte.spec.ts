import type { ComponentProps } from 'svelte';
import { createRawSnippet } from 'svelte';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import Comment from './comment.svelte';

type Scheme = 'light' | 'dark';

/** Render inside a container of the given width with the inherited `color-scheme` forced. */
async function renderIn(
  scheme: Scheme,
  props: ComponentProps<typeof Comment>,
  width = 475,
) {
  const result = await render(Comment, props);
  const roots = document.querySelectorAll<HTMLElement>('.comment');
  const root = roots[roots.length - 1];
  const container = root.parentElement as HTMLElement;
  container.style.colorScheme = scheme;
  container.style.width = `${width}px`;
  return { rerender: result.rerender, root };
}

function parts(root: HTMLElement) {
  const q = (sel: string) => root.querySelector(sel) as HTMLElement;
  return {
    avatar: q('.avatar'),
    author: q('.author'),
    timestamp: q('.timestamp'),
    body: q('.body'),
  };
}

const sample = {
  author: 'Marcus Lee',
  timestamp: '2 hours ago',
  body: 'Should we add rate limiting here before the permission check?',
};

describe('Comment', () => {
  it('shows the author, time and body', async () => {
    await renderIn('light', { ...sample, datetime: '2026-12-20T21:00:00Z' });
    await expect.element(page.getByRole('article')).toBeVisible();
    await expect.element(page.getByText('Marcus Lee')).toBeVisible();
    await expect.element(page.getByText(sample.body)).toBeVisible();
    const time = document.querySelector('time');
    expect(time?.textContent).toBe('2 hours ago');
    expect(time?.getAttribute('datetime')).toBe('2026-12-20T21:00:00Z');
  });

  it('shows a placeholder without an avatar URL, and the image with one', async () => {
    const { root, rerender } = await renderIn('light', sample);
    expect(root.querySelector('img')).toBeNull();
    expect(parts(root).avatar.getAttribute('aria-hidden')).toBe('true');

    await rerender({ avatarUrl: 'https://avatars.githubusercontent.com/u/1' });
    const img = root.querySelector('img.avatar') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(
      'https://avatars.githubusercontent.com/u/1',
    );
    expect(img.alt).toBe('');
  });

  it('renders children in place of the body', async () => {
    const children = createRawSnippet(() => ({
      render: () => '<span class="rich">Rich <b>content</b></span>',
    }));
    const { root } = await renderIn('light', { ...sample, children });
    expect(parts(root).body.querySelector('.rich')).not.toBeNull();
    expect(parts(root).body.textContent).toBe('Rich content');
  });

  it('renders text as escaped text', async () => {
    const body = '<img src=x onerror="alert(1)">';
    const { root } = await renderIn('light', { ...sample, body, author: body });
    expect(parts(root).body.textContent).toBe(body);
    expect(parts(root).author.textContent).toBe(body);
    expect(root.querySelector('img')).toBeNull();
  });

  it('matches the Figma geometry and fills its container', async () => {
    const { root } = await renderIn('light', sample);
    const { avatar, author, timestamp, body } = parts(root);
    const r = root.getBoundingClientRect();
    const a = avatar.getBoundingClientRect();
    const cs = getComputedStyle(root);

    expect(r.width).toBe(475);
    expect(cs.paddingLeft).toBe('16px');
    expect(cs.paddingTop).toBe('12px');
    expect(cs.borderTopWidth).toBe('1px');
    expect(cs.borderRadius).toBe('8px');
    expect(a.width).toBe(32);
    expect(a.height).toBe(32);
    expect(getComputedStyle(avatar).borderRadius).toBe('16px');
    expect(a.left - r.left).toBe(17);
    expect(a.top - r.top).toBe(13);
    // 12px between avatar and content, 8px between author and time.
    expect(author.getBoundingClientRect().left - a.right).toBe(12);
    expect(
      timestamp.getBoundingClientRect().left -
        author.getBoundingClientRect().right,
    ).toBeCloseTo(8, 0);

    expect(getComputedStyle(author).fontSize).toBe('13px');
    expect(getComputedStyle(author).fontWeight).toBe('600');
    expect(getComputedStyle(timestamp).fontSize).toBe('12px');
    expect(getComputedStyle(body).fontSize).toBe('14px');
    expect(getComputedStyle(body).fontFamily).toContain('Geist');
  });

  it.each([
    [
      'light',
      'rgb(248, 250, 252)',
      'rgba(0, 0, 0, 0)',
      'rgb(148, 163, 184)',
      'rgb(15, 23, 42)',
      'rgb(148, 163, 184)',
      'rgb(71, 85, 105)',
    ],
    [
      'dark',
      'rgb(15, 17, 21)',
      'rgb(33, 38, 45)',
      'rgb(72, 79, 88)',
      'rgb(201, 209, 217)',
      'rgb(139, 148, 158)',
      'rgb(201, 209, 217)',
    ],
  ] as const)(
    'applies the %s Figma colors',
    async (scheme, bg, border, avatarBg, authorColor, timeColor, bodyColor) => {
      const { root } = await renderIn(scheme, sample);
      const { avatar, author, timestamp, body } = parts(root);
      const cs = getComputedStyle(root);
      expect(cs.backgroundColor).toBe(bg);
      expect(cs.borderTopColor).toBe(border);
      expect(getComputedStyle(avatar).backgroundColor).toBe(avatarBg);
      expect(getComputedStyle(author).color).toBe(authorColor);
      expect(getComputedStyle(timestamp).color).toBe(timeColor);
      expect(getComputedStyle(body).color).toBe(bodyColor);
    },
  );

  it('wraps long bodies inside the container and keeps the time visible', async () => {
    const { root } = await renderIn(
      'dark',
      {
        author: 'A very long display name that would not fit on one line',
        timestamp: '2 hours ago',
        body: `${'word '.repeat(60)}${'x'.repeat(200)}`,
      },
      320,
    );
    const { author, timestamp, body } = parts(root);
    const r = root.getBoundingClientRect();
    expect(r.width).toBe(320);
    expect(body.getBoundingClientRect().right).toBeLessThanOrEqual(
      r.right - 17,
    );
    expect(body.scrollWidth).toBe(body.clientWidth);
    expect(body.getBoundingClientRect().height).toBeGreaterThan(40);
    expect(getComputedStyle(author).textOverflow).toBe('ellipsis');
    expect(timestamp.scrollWidth).toBe(timestamp.clientWidth);
    expect(timestamp.getBoundingClientRect().right).toBeLessThanOrEqual(
      r.right - 17,
    );
  });

  it('truncates a long timestamp instead of overflowing the card', async () => {
    const longTime =
      'Sunday, December 20, 2026 at 3:52:47 PM Pacific Standard Time';
    const { root } = await renderIn(
      'light',
      { author: 'Marcus Lee', timestamp: longTime, body: 'Hi' },
      320,
    );
    const { author, timestamp } = parts(root);
    const r = root.getBoundingClientRect();
    const t = timestamp.getBoundingClientRect();
    expect(r.width).toBe(320);
    expect(t.right).toBeLessThanOrEqual(r.right - 17);
    expect(getComputedStyle(timestamp).textOverflow).toBe('ellipsis');
    expect(timestamp.scrollWidth).toBeGreaterThan(timestamp.clientWidth);
    expect(timestamp.title).toBe(longTime);
    expect(timestamp.textContent).toBe(longTime);
    // Capped at half the header, so the author keeps the other half.
    const meta = (
      root.querySelector('.meta') as HTMLElement
    ).getBoundingClientRect();
    expect(t.width).toBeLessThanOrEqual(meta.width / 2 + 0.5);
    expect(author.textContent).toBe('Marcus Lee');
    expect(author.scrollWidth).toBe(author.clientWidth);
  });

  it('merges a custom class', async () => {
    const { root } = await renderIn('light', { ...sample, class: 'custom' });
    expect(root).toHaveClass('comment');
    expect(root).toHaveClass('custom');
  });
});
