import type { ComponentProps } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import CommentInput, { COMMENT_INPUT_PLACEHOLDER } from './commentInput.svelte';

type Scheme = 'light' | 'dark';

/** Render inside a container of the given width with the inherited `color-scheme` forced. */
async function renderIn(
  scheme: Scheme,
  props: ComponentProps<typeof CommentInput> = {},
  width = 406,
) {
  const result = await render(CommentInput, props);
  const roots = document.querySelectorAll<HTMLElement>('.comment-input');
  const root = roots[roots.length - 1];
  const container = root.parentElement as HTMLElement;
  container.style.colorScheme = scheme;
  container.style.width = `${width}px`;
  return { ...result, root };
}

function parts(root: HTMLElement) {
  const q = <T extends HTMLElement = HTMLElement>(sel: string) =>
    root.querySelector(sel) as T;
  return {
    field: q<HTMLTextAreaElement>('textarea'),
    actions: q('.actions'),
    hint: q('.hint'),
    button: q<HTMLButtonElement>('button'),
  };
}

/** Computed value of a color token under the given scheme, for comparing against the component. */
function token(scheme: Scheme, name: string) {
  const probe = document.createElement('span');
  probe.style.colorScheme = scheme;
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

describe('CommentInput', () => {
  it('labels the field and describes it with the hint', async () => {
    await renderIn('light');
    const field = page.getByRole('textbox', { name: 'Review comment' });
    await expect.element(field).toBeVisible();
    await expect
      .element(field)
      .toHaveAttribute('placeholder', COMMENT_INPUT_PLACEHOLDER);
    await expect
      .element(field)
      .toHaveAccessibleDescription('Markdown supported');
    await expect
      .element(page.getByRole('button', { name: 'Add comment' }))
      .toHaveAttribute('type', 'submit');
  });

  it('keeps Enter as a newline and sends the Markdown source unchanged', async () => {
    const onsubmit = vi.fn();
    await renderIn('light', { onsubmit });
    const field = page.getByRole('textbox', { name: 'Review comment' });
    await userEvent.click(field);
    await userEvent.keyboard('  - first{Enter}{Enter}    code{Enter}');
    expect(onsubmit).not.toHaveBeenCalled();
    await expect.element(field).toHaveValue('  - first\n\n    code\n');

    await userEvent.click(page.getByRole('button', { name: 'Add comment' }));
    expect(onsubmit).toHaveBeenCalledTimes(1);
    expect(onsubmit).toHaveBeenCalledWith('  - first\n\n    code\n');
    // The caller owns the draft, so the field is not cleared.
    await expect.element(field).toHaveValue('  - first\n\n    code\n');
  });

  it('does not send empty or whitespace-only comments and refocuses the field', async () => {
    const onsubmit = vi.fn();
    const { root } = await renderIn('light', { onsubmit });
    const button = page.getByRole('button', { name: 'Add comment' });
    await userEvent.click(button);
    expect(onsubmit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(parts(root).field);

    await userEvent.keyboard('   {Enter}\t ');
    await userEvent.click(button);
    expect(onsubmit).not.toHaveBeenCalled();
  });

  it('reaches the field and the button with the keyboard and submits with Space', async () => {
    const onsubmit = vi.fn();
    const { root } = await renderIn('dark', { onsubmit, value: 'LGTM' });
    const { field, button } = parts(root);
    await userEvent.tab();
    expect(document.activeElement).toBe(field);
    expect(getComputedStyle(root).outlineStyle).toBe('solid');
    expect(getComputedStyle(root).outlineColor).toBe(
      token('dark', '--color-slate-300'),
    );
    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard(' ');
    expect(onsubmit).toHaveBeenCalledWith('LGTM');
  });

  it('binds the value both ways', async () => {
    const { root, rerender } = await renderIn('light', { value: 'draft' });
    const { field } = parts(root);
    expect(field.value).toBe('draft');
    await rerender({ value: '' });
    expect(field.value).toBe('');
  });

  it('disables the field and the button without submitting', async () => {
    const onsubmit = vi.fn();
    const { root } = await renderIn('light', {
      onsubmit,
      value: 'hi',
      disabled: true,
    });
    const { field, button } = parts(root);
    expect(field.disabled).toBe(true);
    expect(button.disabled).toBe(true);
    (root as HTMLFormElement).requestSubmit();
    expect(onsubmit).not.toHaveBeenCalled();
  });

  it('matches the Figma geometry at the reference width', async () => {
    const { root } = await renderIn('light');
    const { field, actions, hint, button } = parts(root);
    const r = root.getBoundingClientRect();
    const f = field.getBoundingClientRect();
    const a = actions.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    const cs = getComputedStyle(root);

    // Figma's dark frame (26:240) is 406px with its border; light shares that geometry.
    expect(r.width).toBe(406);
    expect(cs.paddingTop).toBe('12px');
    expect(cs.paddingLeft).toBe('16px');
    expect(cs.borderRadius).toBe('8px');
    expect(cs.rowGap).toBe('8px');
    // Field: one 18px row, 372px wide; actions row 8px below, 29px tall.
    expect(f.width).toBe(372);
    expect(f.height).toBe(18);
    expect(f.left - r.left).toBe(17);
    expect(a.top - f.bottom).toBe(8);
    expect(b.height).toBe(29);
    expect(r.bottom - a.bottom).toBe(13);
    // Hint on the left, button flush right.
    expect(hint.getBoundingClientRect().left).toBe(f.left);
    expect(b.right).toBe(f.right);

    const bs = getComputedStyle(button);
    expect(bs.paddingTop).toBe('6px');
    expect(bs.paddingLeft).toBe('12px');
    expect(bs.borderTopLeftRadius).toBe('6px');
    expect(bs.fontSize).toBe('13px');
    expect(bs.fontWeight).toBe('600');
    expect(getComputedStyle(field).fontSize).toBe('14px');
    expect(getComputedStyle(field).fontFamily).toContain('Geist');
    expect(getComputedStyle(hint).fontSize).toBe('11px');
  });

  it.each([
    [
      'light',
      '--color-slate-50',
      null,
      '--color-slate-900',
      '--color-slate-500',
      'rgb(15, 23, 42)',
      'rgb(255, 255, 255)',
    ],
    [
      'dark',
      '--color-zinc-950',
      '--color-zinc-800',
      '--color-slate-300',
      '--color-zinc-400',
      'rgb(201, 209, 217)',
      'rgb(15, 17, 21)',
    ],
  ] as const)(
    'applies the %s color tokens',
    async (scheme, bg, border, text, muted, buttonBg, buttonFg) => {
      // The shared theme tokens keep the palette values the composer used before.
      expect(token(scheme, '--color-inset-token')).toBe(token(scheme, bg));
      expect(token(scheme, '--color-inset-border-token')).toBe(
        border ? token(scheme, border) : 'rgba(0, 0, 0, 0)',
      );
      expect(token(scheme, '--color-on-inset-token')).toBe(token(scheme, text));

      const { root } = await renderIn(scheme);
      const { field, hint, button } = parts(root);
      const cs = getComputedStyle(root);
      expect(cs.backgroundColor).toBe(token(scheme, bg));
      expect(cs.borderTopColor).toBe(
        border ? token(scheme, border) : 'rgba(0, 0, 0, 0)',
      );
      expect(getComputedStyle(field).color).toBe(token(scheme, text));
      expect(getComputedStyle(field, '::placeholder').color).toBe(
        token(scheme, muted),
      );
      expect(getComputedStyle(hint).color).toBe(token(scheme, muted));
      expect(getComputedStyle(button).backgroundColor).toBe(buttonBg);
      expect(getComputedStyle(button).color).toBe(buttonFg);
    },
  );

  it('keeps the placeholder on one row at narrow widths', async () => {
    const { root } = await renderIn('light', {}, 220);
    expect(parts(root).field.getBoundingClientRect().height).toBe(18);
  });

  it('grows with multi-line content', async () => {
    const { root } = await renderIn('light', { value: 'a\nb\nc\nd' });
    expect(parts(root).field.getBoundingClientRect().height).toBe(72);
  });

  it('stays inside narrow containers', async () => {
    const { root } = await renderIn(
      'dark',
      { value: `${'word '.repeat(40)}${'x'.repeat(120)}` },
      220,
    );
    const { field, hint, button } = parts(root);
    const r = root.getBoundingClientRect();
    expect(r.width).toBe(220);
    expect(root.scrollWidth).toBe(root.clientWidth);
    expect(field.scrollWidth).toBe(field.clientWidth);
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
      r.right - 17,
    );
    expect(hint.getBoundingClientRect().right).toBeLessThanOrEqual(
      button.getBoundingClientRect().left,
    );
    expect(button.scrollWidth).toBe(button.clientWidth);
  });

  it('merges a custom class', async () => {
    const { root } = await renderIn('light', { class: 'custom' });
    expect(root).toHaveClass('comment-input');
    expect(root).toHaveClass('custom');
  });
});
