import type {
  DiffFile,
  ReviewCommentsResponse,
  ReviewGroupsResponse,
  ReviewProgressResponse,
} from '@lythium/api/types';
import { flushSync } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import GuidedReview from '#components/guidedReview/guidedReview.svelte';
import Fixture from '#components/reviewWorkspace/navigation.fixture.svelte';
import ReviewWorkspace from '#components/reviewWorkspace/reviewWorkspace.svelte';
import type { ApiResult, GuidedApi } from './guidedApi.ts';
import { GuidedReviewState } from './guidedReview.svelte.ts';
import {
  CURSOR_ATTR,
  keyBelongsElsewhere,
  ReviewNavigator,
} from './reviewNavigator.svelte.ts';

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

/** Runs an action, then lets the cursor repaint after the DOM settles. */
async function act(run: () => boolean) {
  const used = run();
  flushSync();
  await new Promise((r) => setTimeout(r, 0));
  return used;
}

beforeEach(() => page.viewport(1280, 800));

describe('ReviewNavigator in all files', () => {
  it('walks the cards in tree order with J and K, clamped at both ends', async () => {
    const { navigator } = await workspace();
    expect(navigator.focus).toBeNull();

    expect(await act(() => navigator.previousFile())).toBe(true);
    expect(navigator.focus?.path).toBe('src/a.ts');
    expect(cursor('file')[0]).toBe(card('src/a.ts'));

    await act(() => navigator.nextFile());
    await act(() => navigator.nextFile());
    await act(() => navigator.nextFile());
    expect(navigator.focus?.path).toBe('z.ts');
    expect(cursor('file')).toHaveLength(1);
    expect(cursor('file')[0]).toBe(card('z.ts'));
    await expect
      .element(page.getByRole('button', { name: 'z.ts', exact: true }))
      .toHaveAttribute('aria-current', 'true');

    await act(() => navigator.previousFile());
    expect(navigator.focus?.path).toBe('src/big.ts');
  });

  it('opens a collapsed file with Enter, then moves between its lines', async () => {
    const { navigator } = await workspace();
    await act(() => navigator.nextFile());
    await act(() => navigator.nextFile());
    expect(navigator.focus?.path).toBe('src/big.ts');
    expect(card('src/big.ts')?.open).toBe(false);

    // A closed file has no lines, so the arrows are left to scroll the page.
    expect(await act(() => navigator.nextLine())).toBe(false);
    expect(await act(() => navigator.open())).toBe(true);
    await expect.poll(() => card('src/big.ts')?.open).toBe(true);

    expect(await act(() => navigator.nextLine())).toBe(true);
    expect(cursorLine()).toBe('1');
    expect(navigator.focus).toEqual({ path: 'src/big.ts', line: 1 });
    await act(() => navigator.nextLine());
    await act(() => navigator.nextLine());
    // Clamped at the last line: `-x` then `+y`, both line 1 on their side.
    expect(navigator.lineIndex).toBe(1);
    expect(cursor('line')[0]?.dataset.type).toBe('added');
    await act(() => navigator.previousLine());
    expect(cursor('line')[0]?.dataset.type).toBe('removed');
  });

  it('backs out with Esc: the line, then the file, then the cursor', async () => {
    const { navigator } = await workspace();
    await act(() => navigator.nextFile());
    await act(() => navigator.open());
    expect(navigator.lineIndex).toBe(0);
    expect(cursor('line')).toHaveLength(1);

    expect(await act(() => navigator.back())).toBe(true);
    expect(navigator.lineIndex).toBeNull();
    expect(cursor('line')).toHaveLength(0);
    expect(card('src/a.ts')?.open).toBe(true);

    expect(await act(() => navigator.back())).toBe(true);
    await expect.poll(() => card('src/a.ts')?.open).toBe(false);
    expect(navigator.focus?.path).toBe('src/a.ts');

    expect(await act(() => navigator.back())).toBe(true);
    expect(navigator.focus).toBeNull();
    expect(cursor('file')).toHaveLength(0);
    expect(await act(() => navigator.back())).toBe(false);
  });

  it('leaves the view with Esc when it can go back', async () => {
    const onback = vi.fn(() => true);
    const { navigator } = await workspace({ onback });
    expect(await act(() => navigator.back())).toBe(true);
    expect(onback).toHaveBeenCalledOnce();
  });

  it('skips the blanks of the side-by-side layout and reads each side', async () => {
    const { navigator } = await workspace();
    await act(() => navigator.nextFile());
    expect(navigator.focus?.path).toBe('src/a.ts');
    await page.getByText('Side-by-side').click();
    // A new layout starts the cursor over.
    await expect.poll(() => navigator.focus).toBeNull();

    await act(() => navigator.nextFile());
    const lines: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      await act(() => navigator.nextLine());
      lines.push(cursorLine());
    }
    // ` four` on both sides, then `+five` opposite a blank; clamped after.
    expect(lines).toEqual(['4', '4', '5', '5']);
    expect(cursor('line')[0]?.closest('.side')?.classList.contains('new')).toBe(
      true,
    );
  });

  it('keeps the line while highlighted rows replace the plain ones', async () => {
    const { navigator } = await workspace({
      comments: { threads: new Map() },
    });
    await act(() => navigator.nextFile());
    await act(() => navigator.nextLine());
    await act(() => navigator.nextLine());
    expect(navigator.focus).toEqual({ path: 'src/a.ts', line: 5 });
    await expect
      .poll(() => card('src/a.ts')?.querySelector('.shiki-hunk'), {
        timeout: 10000,
      })
      .not.toBeNull();
    await expect
      .poll(() => cursor('line')[0]?.closest('.shiki-hunk'))
      .not.toBeNull();
    expect(cursor('line')[0]?.dataset.commentLine).toBe('5');
    expect(navigator.focus).toEqual({ path: 'src/a.ts', line: 5 });
  });

  it('drops the cursor when a filter hides its file, and keeps it otherwise', async () => {
    const { navigator } = await workspace();
    await act(() => navigator.nextFile());
    const input = page.getByPlaceholder('Filter files...');
    await input.fill('src');
    await expect
      .element(page.getByText('Showing 2 of 3 changed files.'))
      .toBeVisible();
    expect(navigator.focus?.path).toBe('src/a.ts');
    await input.fill('z.ts');
    await expect.poll(() => navigator.focus).toBeNull();
    await input.fill('nothing');
    await expect
      .element(page.getByText('No changed files match “nothing”.'))
      .toBeVisible();
    expect(await act(() => navigator.nextFile())).toBe(false);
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
      await act(step);
    }
    expect(save).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('stops when its view goes away', async () => {
    const { navigator, screen } = await workspace();
    await act(() => navigator.nextFile());
    await screen.unmount();
    expect(navigator.scope).toBeNull();
    expect(navigator.focus).toBeNull();
    expect(await act(() => navigator.nextFile())).toBe(false);
  });
});

const HEAD = 'head1';
const ok = <T>(data: T): Promise<ApiResult<T>> =>
  Promise.resolve({ ok: true, data });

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

    await act(() => navigator.nextFile());
    expect(cursor('file')[0]).toBe(cards()[0]);
    await act(() => navigator.nextLine());
    expect(navigator.focus).toEqual({ path: 'src/api.ts', line: 2 });

    await act(() => navigator.nextFile());
    expect(cursor('file')[0]).toBe(cards()[1]);
    expect(navigator.focus).toEqual({ path: 'src/api.ts', line: null });
    await act(() => navigator.nextLine());
    expect(navigator.focus).toEqual({ path: 'src/api.ts', line: 4 });
  });

  it('opens the comment box on the focused line with Enter, without saving', async () => {
    const { api, navigator } = await guided();
    await act(() => navigator.nextFile());
    await act(() => navigator.open());
    expect(navigator.focus?.line).toBe(2);
    expect(await act(() => navigator.open())).toBe(true);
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
    await act(() => navigator.nextFile());
    expect(navigator.focus).not.toBeNull();
    await page.getByRole('button', { name: /User interface/ }).click();
    await expect
      .element(page.getByRole('heading', { name: 'User interface' }))
      .toBeVisible();
    await expect.poll(() => navigator.focus).toBeNull();
    await act(() => navigator.nextFile());
    expect(navigator.focus?.path).toBe('src/ui.ts');
  });

  it('returns from all files to the groups with Esc', async () => {
    const { navigator } = await guided();
    await page.getByRole('button', { name: 'Show all files' }).click();
    await expect
      .element(page.getByRole('heading', { name: 'Files Review' }))
      .toBeVisible();
    expect(await act(() => navigator.back())).toBe(true);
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
