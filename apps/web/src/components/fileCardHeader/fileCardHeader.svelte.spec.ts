import type { ComponentProps } from 'svelte';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import FileCardHeader from './fileCardHeader.svelte';

type Scheme = 'light' | 'dark';

/** Render inside a container of the given width with the inherited `color-scheme` forced. */
async function renderIn(
  scheme: Scheme,
  props: ComponentProps<typeof FileCardHeader>,
  width = 800,
) {
  const result = await render(FileCardHeader, props);
  const headers = document.querySelectorAll<HTMLElement>('.file-card-header');
  const root = headers[headers.length - 1];
  const container = root.parentElement as HTMLElement;
  container.style.colorScheme = scheme;
  container.style.width = `${width}px`;
  await document.fonts.ready;
  return { rerender: result.rerender, root };
}

function parts(root: HTMLElement) {
  const q = (sel: string) => root.querySelector(sel) as HTMLElement;
  return {
    path: q('.path'),
    dir: q('.dir'),
    base: q('.base'),
    stats: q('.diff-stats'),
    additions: q('.additions'),
    deletions: q('.deletions'),
  };
}

const sample = {
  filename: 'src/api/routes/admin.ts',
  additions: 12,
  deletions: 4,
};

const longPath =
  'packages/api/src/routes/admin/organizations/members/invitations/handlers/resendInvitationEmail.ts';

describe('FileCardHeader', () => {
  it('shows the supplied path and signed totals', async () => {
    const { root } = await renderIn('light', sample);
    const { path, dir, base, additions, deletions } = parts(root);
    expect(path.textContent).toBe('src/api/routes/admin.ts');
    expect(path.title).toBe('src/api/routes/admin.ts');
    expect(dir.textContent).toBe('src/api/routes/');
    expect(base.textContent).toBe('admin.ts');
    expect(additions.textContent).toBe('+12');
    expect(deletions.textContent).toBe('\u22124');
  });

  it('updates when props change', async () => {
    const { root, rerender } = await renderIn('light', sample);
    await rerender({ filename: 'README.md', additions: 3, deletions: 7 });
    const { path, dir, base, additions, deletions } = parts(root);
    expect(path.textContent).toBe('README.md');
    expect(dir).toBeNull();
    expect(base.textContent).toBe('README.md');
    expect(additions.textContent).toBe('+3');
    expect(deletions.textContent).toBe('\u22127');
    await expect.element(page.getByText('README.md')).toBeVisible();
  });

  it('shows zero counts, and defaults missing counts to zero', async () => {
    const { root, rerender } = await renderIn('light', {
      filename: 'README.md',
      additions: 0,
      deletions: 0,
    });
    expect(parts(root).additions.textContent).toBe('+0');
    expect(parts(root).deletions.textContent).toBe('\u22120');

    await rerender({ additions: undefined, deletions: 5 });
    expect(parts(root).additions.textContent).toBe('+0');
    expect(parts(root).deletions.textContent).toBe('\u22125');
  });

  it('renders the path as escaped text', async () => {
    const filename = 'src/<img src=x onerror="alert(1)">.ts';
    const { root } = await renderIn('light', { ...sample, filename });
    expect(parts(root).path.textContent).toBe(filename);
    expect(root.querySelector('img')).toBeNull();
  });

  it('matches the Figma geometry and fills its container', async () => {
    const { root } = await renderIn('light', sample);
    const { path, stats, additions, deletions } = parts(root);
    const r = root.getBoundingClientRect();
    const p = path.getBoundingClientRect();
    const s = stats.getBoundingClientRect();
    const cs = getComputedStyle(root);

    expect(r.width).toBe(800);
    expect(r.height).toBe(43);
    expect(cs.paddingLeft).toBe('16px');
    expect(cs.paddingRight).toBe('16px');
    expect(cs.paddingTop).toBe('12px');
    expect(cs.paddingBottom).toBe('12px');
    expect(cs.borderTopWidth).toBe('1px');
    expect(cs.borderRadius).toBe('8px');

    // Path flush left, stats flush right, both inside the 1px border + 16px padding.
    expect(p.left - r.left).toBe(17);
    expect(r.right - s.right).toBe(17);
    expect(p.height).toBe(17);
    // Vertically centred.
    expect(p.top - r.top).toBe(13);
    expect(
      Math.abs(s.top + s.height / 2 - (r.top + r.height / 2)),
    ).toBeLessThan(1);

    // DiffStats spacing between the signed figures.
    expect(
      deletions.getBoundingClientRect().left -
        additions.getBoundingClientRect().right,
    ).toBe(8);

    const ps = getComputedStyle(path);
    expect(ps.fontSize).toBe('13px');
    expect(ps.fontWeight).toBe('600');
    expect(ps.fontFamily).toContain('Geist Mono');
    expect(ps.fontFamily).toContain('monospace');
  });

  it.each([
    [
      'light',
      'rgb(248, 250, 252)',
      'rgb(226, 232, 240)',
      'rgb(15, 23, 42)',
      'rgb(19, 115, 51)',
      'rgb(197, 34, 31)',
    ],
    [
      'dark',
      'rgb(22, 27, 34)',
      'rgb(33, 38, 45)',
      'rgb(201, 209, 217)',
      'rgb(63, 185, 80)',
      'rgb(248, 81, 73)',
    ],
  ] as const)(
    'applies the %s Figma colors',
    async (scheme, bg, border, pathColor, addColor, delColor) => {
      const { root } = await renderIn(scheme, sample);
      const { path, additions, deletions } = parts(root);
      const cs = getComputedStyle(root);
      expect(cs.backgroundColor).toBe(bg);
      expect(cs.borderTopColor).toBe(border);
      expect(cs.borderLeftColor).toBe(border);
      expect(getComputedStyle(path).color).toBe(pathColor);
      expect(getComputedStyle(additions).color).toBe(addColor);
      expect(getComputedStyle(deletions).color).toBe(delColor);
    },
  );

  it('keeps long paths on one line and the counts visible at narrow widths', async () => {
    const { root } = await renderIn(
      'light',
      { filename: longPath, additions: 1284, deletions: 976 },
      360,
    );
    const { path, dir, base, stats, additions, deletions } = parts(root);
    const r = root.getBoundingClientRect();
    const s = stats.getBoundingClientRect();

    // Container width is respected and the row stays single-line.
    expect(r.width).toBe(360);
    expect(r.height).toBe(43);
    expect(path.textContent).toBe(longPath);
    expect(path.title).toBe(longPath);

    // Counts are whole and inside the header.
    expect(s.right).toBeLessThanOrEqual(r.right - 17);
    expect(stats.scrollWidth).toBe(stats.clientWidth);
    expect(path.getBoundingClientRect().right).toBeLessThanOrEqual(s.left);
    await expect.element(page.getByText('+1284')).toBeVisible();
    await expect.element(page.getByText('\u2212976')).toBeVisible();
    expect(additions.textContent).toBe('+1284');
    expect(deletions.textContent).toBe('\u2212976');

    // The directory truncates first; the file name stays whole.
    expect(getComputedStyle(dir).textOverflow).toBe('ellipsis');
    expect(dir.scrollWidth).toBeGreaterThan(dir.clientWidth);
    expect(base.scrollWidth).toBe(base.clientWidth);
    expect(base.getBoundingClientRect().right).toBeLessThanOrEqual(
      path.getBoundingClientRect().right + 0.5,
    );
  });

  it('truncates an overlong file name instead of pushing the counts out', async () => {
    const filename = `${'veryLongGeneratedFileName'.repeat(10)}.ts`;
    const { root } = await renderIn(
      'dark',
      { filename, additions: 12, deletions: 4 },
      320,
    );
    const { path, base, stats } = parts(root);
    const r = root.getBoundingClientRect();
    expect(r.width).toBe(320);
    expect(r.height).toBe(43);
    expect(base.scrollWidth).toBeGreaterThan(base.clientWidth);
    expect(getComputedStyle(base).textOverflow).toBe('ellipsis');
    expect(path.getBoundingClientRect().right).toBeLessThanOrEqual(
      stats.getBoundingClientRect().left,
    );
    expect(stats.getBoundingClientRect().right).toBeLessThanOrEqual(
      r.right - 17,
    );
  });

  it('merges a custom class', async () => {
    const { root } = await renderIn('light', {
      ...sample,
      class: 'custom-header',
    });
    expect(root).toHaveClass('file-card-header');
    expect(root).toHaveClass('custom-header');
  });
});
