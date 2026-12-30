import { describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import DescriptionPreview from './descriptionPreview.svelte';

const image =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/%3E";
const description = (images: string[] = [], preview = 'First line.') => ({
  html: `<p>${preview}</p>`,
  preview,
  images,
});
const thumbnails = () => document.querySelectorAll('.preview img');

describe('DescriptionPreview', () => {
  it('opens from anywhere in the row', async () => {
    const onopen = vi.fn();
    await render(DescriptionPreview, { description: description(), onopen });
    await page.getByText('First line.').click();
    await page.getByText('Read more').click();
    expect(onopen).toHaveBeenCalledTimes(2);
    expect(thumbnails()).toHaveLength(0);
  });

  it('cuts a long line off on one row', async () => {
    await render(DescriptionPreview, {
      description: description([], 'Long words here. '.repeat(100)),
      onopen: vi.fn(),
    });
    const text = document.querySelector('.text') as HTMLElement;
    expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    expect(text.clientHeight).toBe(20);
  });

  it('shows at most four thumbnails', async () => {
    await page.viewport(1280, 800);
    await render(DescriptionPreview, {
      description: description(Array(6).fill(image)),
      onopen: vi.fn(),
    });
    expect(thumbnails()).toHaveLength(4);
  });

  it.each([
    ['ready', 'No description provided.'],
    ['failed', 'The PR description could not be loaded.'],
    ['loading', 'Loading PR description…'],
  ] as const)(
    'has nothing to open when %s without one',
    async (state, text) => {
      await render(DescriptionPreview, {
        description: null,
        state,
        onopen: vi.fn(),
      });
      await expect.element(page.getByText(text)).toBeInTheDocument();
      expect(document.querySelector('button')).toBeNull();
    },
  );

  it('keeps one height, so the code below does not move', async () => {
    const heights = new Set<number>();
    const { rerender } = await render(DescriptionPreview, {
      description: null,
      state: 'loading',
      onopen: vi.fn(),
    });
    const measure = () =>
      heights.add(
        (document.querySelector('.preview') as HTMLElement).offsetHeight,
      );
    measure();
    await rerender({ state: 'ready' });
    measure();
    await rerender({ description: description() });
    measure();
    await rerender({ description: description([image]) });
    measure();
    expect(heights.size).toBe(1);
  });
});
