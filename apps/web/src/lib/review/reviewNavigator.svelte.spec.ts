import type {
  DiffFile,
  ReviewCommentsResponse,
  ReviewGroupsResponse,
  ReviewProgressResponse,
} from '@lythium/api/types';
import { settled } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import GuidedReview from '#components/guidedReview/guidedReview.svelte';
import Fixture from '#components/reviewWorkspace/navigation.fixture.svelte';
import ReviewWorkspace from '#components/reviewWorkspace/reviewWorkspace.svelte';
import type { GuidedApi } from './guidedApi.ts';
import { GuidedReviewState } from './guidedReview.svelte.ts';
import {
  CURSOR_ATTR,
  keyBelongsElsewhere,
  ReviewNavigator,
} from './reviewNavigator.svelte.ts';
import { ok } from './testing.ts';

const file = (filename: string, patch: string, changes = 2): DiffFile => ({
  filename,
  status: 'modified',
  additions: 1,
  deletions: 1,
  changes,
  patch,
});

const files = [
  file('z.ts', '@@ -1,2 +1,2 @@\n ctx\n-old\n+new'),
  file('src/a.ts', '@@ -4,1 +4,2 @@\n four\n+five'),
  file('src/big.ts', '@@ -1 +1 @@\n-x\n+y', 5000),
];

const card = (path: string) =>
  document.getElementById(`file-${path}`) as HTMLDetailsElement | null;
const cursor = (kind: 'file' | 'line') =>
  document.querySelectorAll<HTMLElement>(`[${CURSOR_ATTR}="${kind}"]`);
const cursorLine = () => cursor('line')[0]?.dataset.line;

async function workspace(props: Record<string, unknown> = {}) {
  const navigator = new ReviewNavigator();
  const save = vi.fn(() => Promise.resolve());
  const screen = await render(Fixture, {
    navigator,
    view: ReviewWorkspace,
    viewProps: { files, viewed: { paths: [], save }, ...props },
  });
  return { navigator, save, screen };
}

/**
 * Resolves after the next DOM change under `target`. Observers are notified in
 * the order they were made, so the navigator's has run, and any repaint it
 * queued has drawn, by the time this resolves.
 */
const mutated = (target: Node) =>
  new Promise<void>((resolve) => {
    const seen = new MutationObserver(() => {
      seen.disconnect();
      resolve();
    });
    seen.observe(target, { childList: true, subtree: true });
  });

beforeEach(() => page.viewport(1280, 800));

describe('ReviewNavigator in all files', () => {
  it('walks the cards in tree order with J and K, clamped at both ends', async () => {
    const { navigator } = await workspace();
    await expect.poll(() => navigator.focus).toBeNull();

    expect(navigator.previousFile()).toBe(true);
    await settled();
    await expect.poll(() => navigator.focus?.path).toBe('src/a.ts');
    await expect.poll(() => cursor('file')[0]).toBe(card('src/a.ts'));

    navigator.nextFile();
    await settled();
    navigator.nextFile();
    await settled();
    navigator.nextFile();
    await settled();
    await expect.poll(() => navigator.focus?.path).toBe('z.ts');
    await expect.poll(() => cursor('file')).toHaveLength(1);
    await expect.poll(() => cursor('file')[0]).toBe(card('z.ts'));
    await expect
      .element(page.getByRole('button', { name: 'z.ts', exact: true }))
      .toHaveAttribute('aria-current', 'true');

    navigator.previousFile();
    await settled();
    await expect.poll(() => navigator.focus?.path).toBe('src/big.ts');
  });

  it('opens a collapsed file with Enter, then moves between its lines', async () => {
    const { navigator } = await workspace();
    navigator.nextFile();
    await settled();
    navigator.nextFile();
    await settled();
    await expect.poll(() => navigator.focus?.path).toBe('src/big.ts');
    expect(card('src/big.ts')?.open).toBe(false);

    // A closed file has no lines, so the arrows are left to scroll the page.
    expect(navigator.nextLine()).toBe(false);
    await settled();
    expect(navigator.open()).toBe(true);
    await settled();
    await expect.poll(() => card('src/big.ts')?.open).toBe(true);
    // The opened card renders its rows on the toggle event.
    await expect
      .poll(() => card('src/big.ts')?.querySelector('[data-line]'))
      .toBeTruthy();

    expect(navigator.nextLine()).toBe(true);
    await settled();
    await expect.poll(() => cursorLine()).toBe('1');
    await expect
      .poll(() => navigator.focus)
      .toEqual({ path: 'src/big.ts', line: 1 });
    navigator.nextLine();
    await settled();
    navigator.nextLine();
    await settled();
    // Clamped at the last line: `-x` then `+y`, both line 1 on their side.
    await expect.poll(() => navigator.lineIndex).toBe(1);
    await expect.poll(() => cursor('line')[0]?.dataset.type).toBe('added');
    navigator.previousLine();
    await settled();
    await expect.poll(() => cursor('line')[0]?.dataset.type).toBe('removed');
  });

  it('backs out with Esc: the line, then the file, then the cursor', async () => {
    const { navigator } = await workspace();
    navigator.nextFile();
    await settled();
    navigator.open();
    await settled();
    await expect.poll(() => navigator.lineIndex).toBe(0);
    await expect.poll(() => cursor('line')).toHaveLength(1);

    expect(navigator.back()).toBe(true);
    await settled();
    await expect.poll(() => navigator.lineIndex).toBeNull();
    await expect.poll(() => cursor('line')).toHaveLength(0);
    expect(card('src/a.ts')?.open).toBe(true);

    expect(navigator.back()).toBe(true);
    await settled();
    await expect.poll(() => card('src/a.ts')?.open).toBe(false);
    await expect.poll(() => navigator.focus?.path).toBe('src/a.ts');

    expect(navigator.back()).toBe(true);
    await settled();
    await expect.poll(() => navigator.focus).toBeNull();
    await expect.poll(() => cursor('file')).toHaveLength(0);
    expect(navigator.back()).toBe(false);
    await settled();
  });

  it('leaves the view with Esc when it can go back', async () => {
    const onback = vi.fn(() => true);
    const { navigator } = await workspace({ onback });
    expect(navigator.back()).toBe(true);
    await settled();
    expect(onback).toHaveBeenCalledOnce();
  });

  it('skips the blanks of the side-by-side layout and reads each side', async () => {
    const { navigator } = await workspace();
    navigator.nextFile();
    await settled();
    await expect.poll(() => navigator.focus?.path).toBe('src/a.ts');
    await page.getByText('Side-by-side').click();
    // A new layout starts the cursor over.
    await expect.poll(() => navigator.focus).toBeNull();

    navigator.nextFile();
    await settled();
    const lines: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      navigator.nextLine();
      await settled();
      lines.push(cursorLine());
    }
    // ` four` on both sides, then `+five` opposite a blank; clamped after.
    expect(lines).toEqual(['4', '4', '5', '5']);
    await expect
      .poll(() =>
        cursor('line')[0]?.closest('.side')?.classList.contains('new'),
      )
      .toBe(true);
  });

  it('keeps the line while highlighted rows replace the plain ones', async () => {
    const { navigator } = await workspace({
      comments: { threads: new Map() },
    });
    navigator.nextFile();
    await settled();
    navigator.nextLine();
    await settled();
    navigator.nextLine();
    await settled();
    await expect
      .poll(() => navigator.focus)
      .toEqual({ path: 'src/a.ts', line: 5 });
    await expect
      .poll(() => card('src/a.ts')?.querySelector('.shiki-hunk'), {
        timeout: 10000,
      })
      .not.toBeNull();
    await expect
      .poll(() => cursor('line')[0]?.closest('.shiki-hunk'))
      .not.toBeNull();
    await expect.poll(() => cursor('line')[0]?.dataset.commentLine).toBe('5');
    await expect
      .poll(() => navigator.focus)
      .toEqual({ path: 'src/a.ts', line: 5 });
  });

  it("repaints for the focused card's rows, not another card's", async () => {
    const { navigator } = await workspace();
    navigator.nextFile();
    await settled();
    navigator.nextLine();
    await settled();
    expect(navigator.focus).toEqual({ path: 'src/a.ts', line: 4 });
    // Every repaint clears and redraws the cursor attributes.
    let painted = 0;
    const paints = new MutationObserver((records) => {
      painted += records.length;
    });
    const repaints = () => painted + paints.takeRecords().length;
    paints.observe(document.body, {
      attributes: true,
      attributeFilter: [CURSOR_ATTR],
      subtree: true,
    });
    try {
      const sibling = card('z.ts')?.querySelector('[data-line]');
      expect(sibling).toBeInstanceOf(HTMLElement);
      if (!sibling) return;
      let seen = mutated(sibling);
      sibling.append(document.createElement('span'));
      await seen;
      expect(repaints()).toBe(0);

      // A row of the focused card re-rendered: the cursor moves to its replacement.
      const row = cursor('line')[0];
      const copy = row.cloneNode(true) as HTMLElement;
      copy.removeAttribute(CURSOR_ATTR);
      seen = mutated(card('src/a.ts') as HTMLElement);
      row.replaceWith(copy);
      await seen;
      expect(cursor('line')[0]).toBe(copy);
      expect(repaints()).toBeGreaterThan(0);
    } finally {
      paints.disconnect();
    }
  });

  it('drops the cursor when a filter hides its file, and keeps it otherwise', async () => {
    const { navigator } = await workspace();
    navigator.nextFile();
    await settled();
    const input = page.getByPlaceholder('Filter files...');
    await input.fill('src');
    await expect
      .element(page.getByText('Showing 2 of 3 changed files.'))
      .toBeVisible();
    await expect.poll(() => navigator.focus?.path).toBe('src/a.ts');
    await input.fill('z.ts');
    await expect.poll(() => navigator.focus).toBeNull();
    await input.fill('nothing');
    await expect
      .element(page.getByText('No changed files match “nothing”.'))
      .toBeVisible();
    expect(navigator.nextFile()).toBe(false);
    await settled();
  });

  it('keeps a cursor picked again after Esc through a filter that shows its file', async () => {
    const { navigator } = await workspace();
    navigator.nextFile();
    await settled();
    navigator.back();
    await settled();
    await expect.poll(() => card('src/a.ts')?.open).toBe(false);
    expect(navigator.back()).toBe(true);
    await settled();
    await expect.poll(() => navigator.focus).toBeNull();

    navigator.nextFile();
    await settled();
    await expect.poll(() => navigator.focus?.path).toBe('src/a.ts');
    await page.getByPlaceholder('Filter files...').fill('src');
    await expect
      .element(page.getByText('Showing 2 of 3 changed files.'))
      .toBeVisible();
    await settled();
    expect(navigator.focus?.path).toBe('src/a.ts');
    await expect.poll(() => cursor('file')).toHaveLength(1);
    await expect.poll(() => cursor('file')[0]).toBe(card('src/a.ts'));
  });

  it('never saves a Viewed mark or anything else while navigating', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { navigator, save } = await workspace();
    for (const step of [
      () => navigator.nextFile(),
      () => navigator.open(),
      () => navigator.nextLine(),
      () => navigator.back(),
      () => navigator.back(),
      () => navigator.nextFile(),
      () => navigator.open(),
    ]) {
      step();
      await settled();
    }
    expect(save).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('stops when its view goes away', async () => {
    const { navigator, screen } = await workspace();
    navigator.nextFile();
    await settled();
    await screen.unmount();
    expect(navigator.scope).toBeNull();
    await expect.poll(() => navigator.focus).toBeNull();
    expect(navigator.nextFile()).toBe(false);
    await settled();
  });
});

const HEAD = 'head1';

const guidedFiles = [
  file('src/api.ts', '@@ -1,4 +1,4 @@\n one\n-two\n+TWO\n three\n-four\n+FOUR'),
  file('src/ui.ts', '@@ -1 +1 @@\n-old ui\n+new ui'),
];

const groupsData = (): ReviewGroupsResponse => ({
  headSha: HEAD,
  totalFiles: 2,
  canEdit: true,
  unassigned: [],
  groups: [
    {
      id: 10,
      name: 'API changes',
      description: null,
      position: 0,
      source: 'manual',
      createdBy: 1,
      // The same file twice, as two ranges.
      files: [
        { path: 'src/api.ts', startLine: 2, endLine: 2 },
        { path: 'src/api.ts', startLine: 4, endLine: 4 },
      ],
    },
    {
      id: 20,
      name: 'User interface',
      description: null,
      position: 1,
      source: 'manual',
      createdBy: 1,
      files: [{ path: 'src/ui.ts', startLine: null, endLine: null }],
    },
  ],
});

const progressData = (): ReviewProgressResponse => ({
  headSha: HEAD,
  groups: { total: 2, reviewed: 0, reviewedIds: [] },
  files: { total: 2, viewed: 0, viewedPaths: [] },
});

const commentsData = (): ReviewCommentsResponse => ({
  headSha: HEAD,
  files: [],
  pendingReview: null,
  truncated: false,
});

async function guided() {
  const api = {
    groups: vi.fn(() => ok(groupsData())),
    progress: vi.fn(() => ok(progressData())),
    comments: vi.fn(() => ok(commentsData())),
    setGroupReviewed: vi.fn(() => ok(undefined)),
    createComment: vi.fn(),
    reply: vi.fn(),
    submitReview: vi.fn(),
  } as unknown as GuidedApi;
  const review = new GuidedReviewState(api, HEAD);
  await review.load();
  const navigator = new ReviewNavigator();
  await render(Fixture, {
    navigator,
    view: GuidedReview,
    viewProps: { files: guidedFiles, review },
  });
  await expect
    .element(page.getByRole('heading', { name: 'API changes' }))
    .toBeVisible();
  return { api, navigator };
}

describe('ReviewNavigator in a review group', () => {
  it('tells two ranges of the same file apart', async () => {
    const { navigator } = await guided();
    const cards = () => [...document.querySelectorAll('.group-file-card')];
    expect(cards()).toHaveLength(2);

    navigator.nextFile();
    await settled();
    await expect.poll(() => cursor('file')[0]).toBe(cards()[0]);
    navigator.nextLine();
    await settled();
    await expect
      .poll(() => navigator.focus)
      .toEqual({ path: 'src/api.ts', line: 2 });

    navigator.nextFile();
    await settled();
    await expect.poll(() => cursor('file')[0]).toBe(cards()[1]);
    await expect
      .poll(() => navigator.focus)
      .toEqual({ path: 'src/api.ts', line: null });
    navigator.nextLine();
    await settled();
    await expect
      .poll(() => navigator.focus)
      .toEqual({ path: 'src/api.ts', line: 4 });
  });

  it('opens the comment box on the focused line with Enter, without saving', async () => {
    const { api, navigator } = await guided();
    navigator.nextFile();
    await settled();
    navigator.open();
    await settled();
    await expect.poll(() => navigator.focus?.line).toBe(2);
    expect(navigator.open()).toBe(true);
    await settled();
    const box = page.getByRole('textbox', { name: /Comment on .* line 2/ });
    await expect.element(box).toHaveFocus();
    // Keys typed in the comment box are the reviewer's own.
    const typed = new KeyboardEvent('keydown', { key: 'j', bubbles: true });
    Object.defineProperty(typed, 'target', { value: box.element() });
    expect(keyBelongsElsewhere(typed)).toBe(true);
    expect(api.createComment).not.toHaveBeenCalled();
    expect(api.setGroupReviewed).not.toHaveBeenCalled();
  });

  it('starts over in another group', async () => {
    const { navigator } = await guided();
    navigator.nextFile();
    await settled();
    await expect.poll(() => navigator.focus).not.toBeNull();
    await page.getByRole('button', { name: /User interface/ }).click();
    await expect
      .element(page.getByRole('heading', { name: 'User interface' }))
      .toBeVisible();
    await expect.poll(() => navigator.focus).toBeNull();
    navigator.nextFile();
    await settled();
    await expect.poll(() => navigator.focus?.path).toBe('src/ui.ts');
  });

  it('puts the cursor on a file picked in the sidebar, in another group', async () => {
    const { navigator } = await guided();
    await page
      .getByRole('list', { name: 'Files in User interface' })
      .getByRole('button', { name: /src\/ui\.ts/ })
      .click();
    await expect
      .element(page.getByRole('heading', { name: 'User interface' }))
      .toBeVisible();
    await expect
      .poll(() => navigator.focus)
      .toEqual({ path: 'src/ui.ts', line: null });
    await expect
      .poll(() => cursor('file')[0])
      .toBe(document.querySelector('.group-file-card'));

    await page
      .getByRole('list', { name: 'Files in API changes' })
      .getByRole('button', { name: /lines 4–4/ })
      .click();
    await expect
      .element(page.getByRole('heading', { name: 'API changes' }))
      .toBeVisible();
    await expect
      .poll(() => cursor('file')[0])
      .toBe(document.querySelectorAll('.group-file-card')[1]);
    // J and K carry on from there.
    navigator.previousFile();
    await settled();
    await expect
      .poll(() => cursor('file')[0])
      .toBe(document.querySelectorAll('.group-file-card')[0]);
  });

  it('returns from all files to the groups with Esc', async () => {
    const { navigator } = await guided();
    await page.getByRole('button', { name: 'Show all files' }).click();
    await expect
      .element(page.getByRole('heading', { name: 'Files Review' }))
      .toBeVisible();
    expect(navigator.back()).toBe(true);
    await settled();
    await expect
      .element(page.getByRole('heading', { name: 'API changes' }))
      .toBeVisible();
  });
});

describe('keyBelongsElsewhere', () => {
  const key = (init: KeyboardEventInit, target?: Element) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, ...init });
    if (target) Object.defineProperty(event, 'target', { value: target });
    return event;
  };

  it('leaves text fields, open dialogs and modified keys alone', () => {
    const field = document.createElement('input');
    const area = document.createElement('textarea');
    const dialog = document.createElement('dialog');
    document.body.append(field, area, dialog);
    try {
      expect(keyBelongsElsewhere(key({ key: 'j' }))).toBe(false);
      expect(keyBelongsElsewhere(key({ key: 'j' }, field))).toBe(true);
      expect(keyBelongsElsewhere(key({ key: 'Escape' }, area))).toBe(true);
      expect(keyBelongsElsewhere(key({ key: 'k', metaKey: true }))).toBe(true);
      expect(keyBelongsElsewhere(key({ key: 'k', ctrlKey: true }))).toBe(true);
      dialog.showModal();
      expect(keyBelongsElsewhere(key({ key: '?', shiftKey: true }))).toBe(true);
      dialog.close();
      expect(keyBelongsElsewhere(key({ key: '?', shiftKey: true }))).toBe(
        false,
      );
    } finally {
      field.remove();
      area.remove();
      dialog.remove();
    }
  });

  it('leaves Enter and arrows to a focused control', () => {
    const button = document.createElement('button');
    const summary = document.createElement('summary');
    document.body.append(button, summary);
    try {
      expect(keyBelongsElsewhere(key({ key: 'Enter' }, button))).toBe(false);
      expect(
        keyBelongsElsewhere(key({ key: 'Enter' }, button), { native: true }),
      ).toBe(true);
      expect(
        keyBelongsElsewhere(key({ key: 'ArrowDown' }, summary), {
          native: true,
        }),
      ).toBe(true);
      expect(keyBelongsElsewhere(key({ key: 'J' }, summary))).toBe(false);
    } finally {
      button.remove();
      summary.remove();
    }
  });
});
