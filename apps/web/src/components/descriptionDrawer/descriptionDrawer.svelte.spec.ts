import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import DescriptionDrawer from './descriptionDrawer.svelte';

async function open() {
  await page.viewport(1280, 800);
  const onclose = vi.fn();
  const { unmount } = await render(DescriptionDrawer, {
    open: true,
    title: 'PR #8 - Refactor auth',
    html: '<h2>Why</h2><p>Because <code>x</code>.</p>',
    onclose,
  });
  const dialog = page.getByRole('dialog', { name: 'PR description' });
  await expect.element(dialog).toBeVisible();
  return { onclose, unmount, dialog: dialog.element() as HTMLDialogElement };
}

describe('DescriptionDrawer', () => {
  it('shows the rendered description at the right edge', async () => {
    const { dialog } = await open();
    await expect
      .element(page.getByRole('heading', { name: 'Why' }))
      .toBeVisible();
    await expect.element(page.getByText('PR #8 - Refactor auth')).toBeVisible();
    const box = dialog.getBoundingClientRect();
    expect(Math.round(box.width)).toBe(680);
    expect(Math.round(box.right)).toBe(document.documentElement.clientWidth);
  });

  it.each([
    ['Close', () => page.getByRole('button', { name: 'Close' }).click()],
    ['Esc', () => userEvent.keyboard('{Escape}')],
    [
      'a click outside',
      () =>
        userEvent.click(document.documentElement, {
          position: { x: 50, y: 300 },
          force: true,
        }),
    ],
  ])('closes with %s', async (_, close) => {
    const { onclose, dialog } = await open();
    await close();
    await expect.poll(() => dialog.open).toBe(false);
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('stays open for clicks inside it', async () => {
    const { dialog } = await open();
    await page.getByText(/^Because/).click();
    expect(dialog.open).toBe(true);
  });

  it('lets the page scroll again when removed while open', async () => {
    const overflow = () => getComputedStyle(document.documentElement).overflowY;
    const { unmount } = await open();
    expect(overflow()).toBe('hidden');
    await unmount();
    expect(overflow()).not.toBe('hidden');
  });

  it('holds the page behind it still, at the same width', async () => {
    await page.viewport(1280, 800);
    const tall = document.createElement('div');
    tall.style.height = '3000px';
    document.body.append(tall);
    try {
      window.scrollTo(0, 500);
      const width = tall.offsetWidth;
      const { dialog } = await open();
      const overflow = () =>
        getComputedStyle(document.documentElement).overflowY;
      expect(overflow()).toBe('hidden');
      expect(window.scrollY).toBe(500);
      expect(tall.offsetWidth).toBe(width);
      dialog.close();
      await expect.poll(overflow).not.toBe('hidden');
      expect(window.scrollY).toBe(500);
    } finally {
      tall.remove();
    }
  });
});
