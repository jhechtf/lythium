import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import type { ReviewNavigator } from '#lib/review/reviewNavigator.svelte.ts';
import ReviewHotkeys from './reviewHotkeys.fixture.svelte';

function setup() {
  const navigator = {
    nextFile: vi.fn(() => true),
    previousFile: vi.fn(() => true),
    nextLine: vi.fn(() => true),
    previousLine: vi.fn(() => true),
    open: vi.fn(() => true),
    back: vi.fn(() => true),
  };
  const onhelp = vi.fn();
  const ontoggleinfo = vi.fn();
  render(ReviewHotkeys, {
    navigator: navigator as unknown as ReviewNavigator,
    onhelp,
    ontoggleinfo,
  });
  return { navigator, onhelp, ontoggleinfo };
}

const palette = () =>
  document.querySelector(
    'dialog[aria-label="Command palette"]',
  ) as HTMLDialogElement;

describe('ReviewHotkeys', () => {
  it('walks files and lines with J, K and the arrows', async () => {
    const { navigator } = setup();
    await userEvent.keyboard('j');
    await userEvent.keyboard('k');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowUp}');
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Escape}');
    expect(navigator.nextFile).toHaveBeenCalledOnce();
    expect(navigator.previousFile).toHaveBeenCalledOnce();
    expect(navigator.nextLine).toHaveBeenCalledOnce();
    expect(navigator.previousLine).toHaveBeenCalledOnce();
    expect(navigator.open).toHaveBeenCalledOnce();
    expect(navigator.back).toHaveBeenCalledOnce();
  });

  it('opens help once on ?, Shift held or not, but not on /', async () => {
    const { onhelp, navigator } = setup();
    await userEvent.keyboard('{Shift>}?{/Shift}');
    await expect.poll(() => onhelp.mock.calls.length).toBe(1);
    // Layouts that type `?` without Shift.
    await userEvent.keyboard('?');
    await expect.poll(() => onhelp.mock.calls.length).toBe(2);
    await userEvent.keyboard('/');
    expect(onhelp).toHaveBeenCalledTimes(2);
    expect(navigator.nextFile).not.toHaveBeenCalled();
  });

  it('toggles PR info on Shift+I only', async () => {
    const { ontoggleinfo } = setup();
    await userEvent.keyboard('i');
    expect(ontoggleinfo).not.toHaveBeenCalled();
    await userEvent.keyboard('{Shift>}I{/Shift}');
    expect(ontoggleinfo).toHaveBeenCalledOnce();
    await userEvent.keyboard('{Shift>}I{/Shift}');
    expect(ontoggleinfo).toHaveBeenCalledTimes(2);
  });

  it('leaves keys typed in a text field alone', async () => {
    const { navigator, ontoggleinfo, onhelp } = setup();
    const field = page.getByRole('textbox', { name: 'Notes' });
    await field.click();
    await userEvent.keyboard('jk{Shift>}I?{/Shift}{Enter}{Escape}');
    expect(navigator.nextFile).not.toHaveBeenCalled();
    expect(navigator.previousFile).not.toHaveBeenCalled();
    expect(navigator.open).not.toHaveBeenCalled();
    expect(navigator.back).not.toHaveBeenCalled();
    expect(ontoggleinfo).not.toHaveBeenCalled();
    expect(onhelp).not.toHaveBeenCalled();
    expect((field.element() as HTMLTextAreaElement).value).toContain('jkI?');
  });

  it('leaves ? to an open dialog', async () => {
    const { onhelp } = setup();
    const dialog = document.createElement('dialog');
    dialog.append(document.createElement('button'));
    document.body.append(dialog);
    try {
      dialog.showModal();
      await userEvent.keyboard('?');
      expect(onhelp).not.toHaveBeenCalled();
      dialog.close();
      await userEvent.keyboard('?');
      await expect.poll(() => onhelp.mock.calls.length).toBe(1);
    } finally {
      dialog.remove();
    }
  });

  it('lets the command palette keep Mod+K and its own keys', async () => {
    const { navigator } = setup();
    await userEvent.keyboard('{Control>}k{/Control}');
    await expect.poll(() => palette().open).toBe(true);
    expect(navigator.previousFile).not.toHaveBeenCalled();
    await userEvent.keyboard('{ArrowDown}');
    expect(navigator.nextLine).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => palette().open).toBe(false);
    expect(navigator.back).not.toHaveBeenCalled();
    await userEvent.keyboard('j');
    expect(navigator.nextFile).toHaveBeenCalledOnce();
  });

  it('leaves Enter to a focused button', async () => {
    const { navigator } = setup();
    const button = document.createElement('button');
    document.body.append(button);
    try {
      button.focus();
      await userEvent.keyboard('{Enter}');
      expect(navigator.open).not.toHaveBeenCalled();
      await userEvent.keyboard('j');
      expect(navigator.nextFile).toHaveBeenCalledOnce();
    } finally {
      button.remove();
    }
  });
});
