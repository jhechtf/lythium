import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import Command from './command.fixture.svelte';
import {
  commands,
  registerCommand,
  type UnregisterCommand,
} from './command.svelte.js';

const metaK = '{Meta>}k{/Meta}';
const ctrlK = '{Control>}k{/Control}';

const dialog = () => document.querySelector('dialog') as HTMLDialogElement;
const parentShow = () =>
  document.querySelector('[data-testid="palette-show"]')?.textContent;

/** Sends Ctrl+K and reports whether anything prevented its default. */
function ctrlKPrevented() {
  const event = new KeyboardEvent('keydown', {
    key: 'k',
    code: 'KeyK',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  document.body.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('Command', () => {
  let unregister: UnregisterCommand[] = [];

  beforeAll(() => {
    unregister = [
      registerCommand({
        command: 'test.described',
        title: 'Described command',
        description: 'Does a described thing',
        handler: () => {},
      }),
      registerCommand({
        command: 'test.plain',
        title: 'Plain command',
        handler: () => {},
      }),
    ];
  });

  afterAll(() => {
    for (const dispose of unregister) dispose();
  });

  it.each([
    { platform: 'mac', openKeys: metaK, otherKeys: ctrlK },
    { platform: 'windows', openKeys: ctrlK, otherKeys: metaK },
    { platform: 'linux', openKeys: ctrlK, otherKeys: metaK },
  ] as const)(
    'opens on the $platform shortcut with the search focused',
    async ({ platform, openKeys, otherKeys }) => {
      render(Command, { platform });
      expect(dialog().open).toBe(false);
      await userEvent.keyboard(otherKeys);
      expect(dialog().open).toBe(false);
      await userEvent.keyboard(openKeys);
      await expect.poll(() => dialog().open).toBe(true);
      const input = page.getByRole('combobox', { name: 'Search' });
      await expect.element(input).toHaveFocus();
      expect(
        getComputedStyle(
          document.querySelector('.command-palette__search') as HTMLElement,
        ).outlineStyle,
      ).toBe('solid');
    },
  );

  it('closes on Esc', async () => {
    render(Command, { platform: 'windows', show: true });
    await expect.poll(() => dialog().open).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => dialog().open).toBe(false);
    await userEvent.keyboard(ctrlK);
    await expect.poll(() => dialog().open).toBe(true);
  });

  it('writes a native Esc close back to its owner', async () => {
    render(Command, { platform: 'windows' });
    await userEvent.keyboard(ctrlK);
    await expect.poll(() => dialog().open).toBe(true);
    expect(parentShow()).toBe('true');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => dialog().open).toBe(false);
    expect(parentShow()).toBe('false');
  });

  it('opens and closes when its owner says so', async () => {
    const { rerender } = await render(Command, { platform: 'windows' });
    expect(dialog().open).toBe(false);
    await rerender({ show: true });
    await expect.poll(() => dialog().open).toBe(true);
    await expect
      .element(page.getByRole('combobox', { name: 'Search' }))
      .toHaveFocus();
    await rerender({ show: false });
    await expect.poll(() => dialog().open).toBe(false);
    expect(parentShow()).toBe('false');
  });

  it('handles the shortcut only while mounted', async () => {
    const { rerender } = await render(Command, { platform: 'windows' });
    expect(ctrlKPrevented()).toBe(true);
    await expect.poll(() => dialog().open).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => dialog().open).toBe(false);

    await rerender({ mounted: false });
    expect(document.querySelector('dialog')).toBeNull();
    expect(ctrlKPrevented()).toBe(false);
    expect(document.querySelector('dialog')).toBeNull();
    expect(parentShow()).toBe('false');

    await rerender({ mounted: true });
    await userEvent.keyboard(ctrlK);
    await expect.poll(() => dialog().open).toBe(true);
  });

  it('advertises only what the live palette supports', async () => {
    render(Command, { platform: 'windows', show: true });
    const input = page.getByRole('combobox', { name: 'Search' });
    await expect
      .element(input)
      .toHaveAttribute('placeholder', 'Search commands…');
    await expect
      .element(page.getByText('Ctrl+K', { exact: true }))
      .toBeInTheDocument();
    await expect.element(page.getByText('Close')).toBeInTheDocument();
    await expect.element(page.getByText('Navigate')).not.toBeInTheDocument();
    await expect
      .element(page.getByText('Open', { exact: true }))
      .not.toBeInTheDocument();
  });

  it('shows registered command descriptions', async () => {
    render(Command, { platform: 'windows', show: true });
    const option = page.getByRole('option', { name: /Described command/ });
    await expect
      .element(option)
      .toHaveTextContent('Described command Does a described thing');
    const plain = page.getByRole('option', { name: /Plain command/ });
    await expect.element(plain).toBeInTheDocument();
    expect(plain.element().textContent?.trim()).toBe('Plain command');
    expect(
      plain.element().querySelector('.command-palette__description'),
    ).toBeNull();
  });

  it('drops a scoped command when its owner unmounts', async () => {
    const handler = vi.fn();
    const scoped = {
      command: 'test.scoped',
      title: 'Scoped command',
      handler,
    };
    const { rerender } = await render(Command, {
      platform: 'windows',
      show: true,
      scoped,
      scopedGroup: 'test.scope',
    });
    const option = page.getByRole('option', { name: /Scoped command/ });
    await expect.element(option).toBeInTheDocument();
    expect(commands.groupsOf('test.scoped')).toEqual(['test.scope']);
    await expect(commands.execute('test.scoped')).resolves.toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);

    await rerender({ scopeMounted: false });
    await expect.element(option).not.toBeInTheDocument();
    expect(commands.has('test.scoped')).toBe(false);
    expect(commands.groups.has('test.scope')).toBe(false);
    await expect(commands.execute('test.scoped')).resolves.toBe(false);
    expect(handler).toHaveBeenCalledTimes(1);
    await expect
      .element(page.getByRole('option', { name: /Plain command/ }))
      .toBeInTheDocument();

    await rerender({ scopeMounted: true });
    await expect.element(option).toBeInTheDocument();
  });

  it('labels the shortcut with ⌘ on Apple platforms', async () => {
    render(Command, { platform: 'mac', show: true });
    await expect
      .element(page.getByText('⌘K', { exact: true }))
      .toBeInTheDocument();
  });

  it('opens while a text field has focus', async () => {
    render(Command, { platform: 'windows' });
    const field = document.createElement('textarea');
    document.body.append(field);
    try {
      field.focus();
      await userEvent.keyboard(ctrlK);
      await expect.poll(() => dialog().open).toBe(true);
      expect(field.value).toBe('');
    } finally {
      field.remove();
    }
  });
});
