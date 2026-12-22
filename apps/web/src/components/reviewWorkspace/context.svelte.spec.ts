import type {
  ContextEntry,
  ContextFileResponse,
  DiffFile,
} from '@lythium/api/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import type { ApiResult } from '#lib/review/guidedApi.ts';
import ReviewWorkspace from './reviewWorkspace.svelte';

const SHA = 'a'.repeat(40);
const NEW_SHA = 'b'.repeat(40);

const file = (filename: string, changes = 1): DiffFile => ({
  filename,
  status: 'modified',
  additions: changes,
  deletions: 0,
  changes,
  patch: '@@ -0,0 +1 @@\n+line',
});

const files = [
  file('z.ts'),
  file('src/b.ts'),
  file('src/lib/deep/x.ts'),
  file('src/big.ts', 5000),
];

const entry = (
  path: string,
  type: ContextEntry['type'] = 'file',
): ContextEntry => ({
  name: path.split('/').pop() as string,
  path,
  type,
  size: type === 'file' ? 10 : null,
});

const listings: Record<string, ContextEntry[]> = {
  '': [
    entry('src', 'dir'),
    entry('link', 'symlink'),
    entry('README.md'),
    entry('vendor', 'submodule'),
    entry('LICENSE'),
    entry('z.ts'),
    // A repeated entry shows once.
    entry('z.ts'),
  ],
  src: [entry('src/lib', 'dir'), entry('src/b.ts'), entry('src/util.ts')],
  'src/lib': [],
};

type TreeAnswer = ApiResult<{
  headSha: string;
  path: string;
  entries: ContextEntry[];
  truncated: boolean;
}>;

/** Answers for the files in `contents`, and a stock answer for the rest. */
function fakeApi(contents: Record<string, string> = {}) {
  const tree = vi.fn(
    async (_sha: string, path: string): Promise<TreeAnswer> => ({
      ok: true,
      data: {
        headSha: SHA,
        path,
        entries: listings[path] ?? [],
        truncated: false,
      },
    }),
  );
  const fileApi = vi.fn(
    async (
      _sha: string,
      path: string,
    ): Promise<ApiResult<ContextFileResponse>> => ({
      ok: true,
      data: {
        headSha: SHA,
        path,
        kind: 'text',
        content:
          contents[path] ??
          `<img src=x onerror="alert(1)">\nsecond line of ${path}\n`,
        size: 40,
      },
    }),
  );
  return { tree, file: fileApi };
}

const marks = () => ({ paths: [] as string[], save: vi.fn(async () => {}) });

const button = (name: string) =>
  page.getByRole('button', { name, exact: true });
const unchanged = () => page.getByRole('region', { name: 'Unchanged files' });
const alertText = () =>
  document.querySelector(
    '[aria-labelledby="context-files-label"] [role="alert"]',
  )?.textContent ?? '';
const contextCard = () => document.getElementById('context-file');
const diffCards = () => document.querySelectorAll('details').length;
const summaryText = 'Showing 4 of 4 changed files.';

async function setup(api = fakeApi(), headSha = SHA) {
  const viewed = marks();
  const view = await render(ReviewWorkspace, {
    files,
    viewed,
    contextFiles: { api, headSha },
  });
  return { api, viewed, ...view };
}

async function browseRoot() {
  await unchanged()
    .getByRole('button', { name: 'Browse repository root' })
    .click();
  await expect.element(unchanged().getByText('README.md')).toBeVisible();
}

// The file tree is hidden on narrow screens, and Vitest's default is a phone.
beforeEach(() => page.viewport(1280, 800));

describe('ReviewWorkspace unchanged files', () => {
  it('has no browser without a context source', async () => {
    await render(ReviewWorkspace, { files });
    expect(document.body.textContent).not.toContain('Unchanged files');
    expect(
      document.querySelector('[aria-label^="Browse all files"]'),
    ).toBeNull();
  });

  it('keeps the changed-file view and asks GitHub for nothing until asked', async () => {
    const { api } = await setup();
    await expect.element(page.getByText(summaryText)).toBeVisible();
    await expect.element(button('Browse repository root')).toBeVisible();
    expect(api.tree).not.toHaveBeenCalled();
    expect(api.file).not.toHaveBeenCalled();
    expect(diffCards()).toBe(4);
  });

  it('browses the root by keyboard and shows an unchanged file as escaped, read-only text', async () => {
    const { api, viewed } = await setup();
    (button('Browse repository root').element() as HTMLButtonElement).focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(unchanged().getByText('README.md')).toBeVisible();
    expect(api.tree).toHaveBeenCalledExactlyOnceWith(SHA, '');
    expect(api.file).not.toHaveBeenCalled();

    await unchanged().getByRole('button', { name: 'README.md' }).click();
    expect(api.file).toHaveBeenCalledExactlyOnceWith(SHA, 'README.md');
    await expect
      .element(page.getByText('<img src=x onerror="alert(1)">'))
      .toBeVisible();
    const card = contextCard() as HTMLElement;
    expect(card.tagName).toBe('ARTICLE');
    expect(card.querySelector('img')).toBeNull();
    expect(card.textContent).toContain('Unchanged file · read-only');
    expect(card.textContent).toMatch(/2\s+lines/);
    // Not a diff: no Viewed checkbox, no comment actions, no extra card.
    expect(card.querySelector('input')).toBeNull();
    expect(card.querySelector('details')).toBeNull();
    expect(card.textContent).not.toMatch(/comment/i);
    expect(diffCards()).toBe(4);
    await expect.element(page.getByText(summaryText)).toBeVisible();
    expect(viewed.save).not.toHaveBeenCalled();

    await button('Close README.md').click();
    await expect.poll(contextCard).toBeNull();
  });

  it('sends a changed file to its diff instead of reading it', async () => {
    const { api } = await setup();
    await browseRoot();
    // Listed once even though GitHub repeated it.
    expect(
      unchanged()
        .getByRole('button', { name: /^z\.ts/ })
        .all(),
    ).toHaveLength(1);
    await button('z.ts Changed').click();
    expect(api.file).not.toHaveBeenCalled();
    expect(contextCard()).toBeNull();
    await expect
      .element(button('z.ts'))
      .toHaveAttribute('aria-current', 'true');
    expect(
      (document.getElementById('file-z.ts') as HTMLDetailsElement).open,
    ).toBe(true);
  });

  it('browses a changed folder by its full path, and the root from there', async () => {
    const { api } = await setup();
    await button('Browse all files in src/lib/deep').click();
    expect(api.tree).toHaveBeenLastCalledWith(SHA, 'src/lib/deep');
    await expect.element(unchanged().getByText('src/lib/deep')).toBeVisible();

    await button('Browse all files in src').click();
    expect(api.tree).toHaveBeenLastCalledWith(SHA, 'src');
    await expect.element(unchanged().getByText('util.ts')).toBeVisible();
    await expect.element(button('b.ts Changed')).toBeVisible();

    // Expanding a folder lists it on demand.
    await unchanged().getByRole('button', { name: 'lib', exact: true }).click();
    expect(api.tree).toHaveBeenLastCalledWith(SHA, 'src/lib');
    await expect
      .element(unchanged().getByText('This folder is empty.'))
      .toBeVisible();

    await button('Browse repository root').click();
    expect(api.tree).toHaveBeenLastCalledWith(SHA, '');
    await button('Stop browsing').click();
    await expect.element(button('Browse repository root')).toBeVisible();
    expect(unchanged().getByText('README.md').query()).toBeNull();
  });

  it('says a folder failed to list and tries again', async () => {
    const api = fakeApi();
    api.tree.mockResolvedValueOnce({
      ok: false,
      error: { status: 403, message: 'GitHub denied access to this resource' },
    });
    await setup(api);
    await button('Browse repository root').click();
    await expect
      .poll(() => alertText())
      .toContain('GitHub denied access to this resource');
    await unchanged().getByRole('button', { name: 'Try again' }).click();
    await expect.element(unchanged().getByText('README.md')).toBeVisible();
  });

  it('shows a loading state while a file is read', async () => {
    const api = fakeApi();
    let finish = () => {};
    api.file.mockImplementationOnce(
      (_sha, path) =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              ok: true,
              data: { headSha: SHA, path, kind: 'text', content: '', size: 0 },
            });
        }),
    );
    await setup(api);
    await browseRoot();
    await unchanged().getByRole('button', { name: 'README.md' }).click();
    await expect.element(page.getByText('Loading file…')).toBeVisible();
    finish();
    await expect.element(page.getByText('This file is empty.')).toBeVisible();
  });

  it.each([
    ['binary', /looks binary/],
    ['too_large', /too large to show here \(2 KB\)/],
  ] as const)('explains %s files', async (reason, message) => {
    const api = fakeApi();
    api.file.mockResolvedValueOnce({
      ok: true,
      data: {
        headSha: SHA,
        path: 'README.md',
        kind: 'unsupported',
        reason,
        size: 2048,
      },
    });
    await setup(api);
    await browseRoot();
    await unchanged().getByRole('button', { name: 'README.md' }).click();
    await expect.element(page.getByText(message)).toBeVisible();
    expect(contextCard()?.querySelector('pre')).toBeNull();
  });

  it('explains symlinks and submodules without reading them', async () => {
    const { api } = await setup();
    await browseRoot();
    await button('link Link').click();
    await expect.element(page.getByText(/symbolic link/)).toBeVisible();
    await button('vendor Submodule').click();
    await expect.element(page.getByText(/is a submodule/)).toBeVisible();
    expect(api.file).not.toHaveBeenCalled();
  });

  it('keeps reviewing diffs when a file fails to load', async () => {
    const api = fakeApi();
    api.file.mockResolvedValueOnce({
      ok: false,
      error: { status: 502, message: 'Could not load this file' },
    });
    const { viewed } = await setup(api);
    await browseRoot();
    await unchanged().getByRole('button', { name: 'README.md' }).click();
    await expect
      .element(page.getByText('Could not load this file'))
      .toBeVisible();
    await page.getByRole('checkbox', { name: 'Viewed: z.ts' }).click();
    expect(viewed.save).toHaveBeenCalledExactlyOnceWith('z.ts', true);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect
      .element(page.getByText('second line of README.md'))
      .toBeVisible();
  });

  it('shows only the file picked last when answers arrive out of order', async () => {
    const api = fakeApi();
    let finishFirst = () => {};
    api.file.mockImplementationOnce(
      (_sha, path) =>
        new Promise((resolve) => {
          finishFirst = () =>
            resolve({
              ok: true,
              data: {
                headSha: SHA,
                path,
                kind: 'text',
                content: 'late answer',
                size: 11,
              },
            });
        }),
    );
    await setup(api);
    await button('Browse all files in src').click();
    await unchanged().getByRole('button', { name: 'util.ts' }).click();
    await browseRoot();
    await unchanged().getByRole('button', { name: 'README.md' }).click();
    await expect
      .element(page.getByText('second line of README.md'))
      .toBeVisible();
    finishFirst();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.body.textContent).not.toContain('late answer');
    expect(contextCard()?.textContent).toContain('README.md');
  });

  it('refuses an answer for another head', async () => {
    const api = fakeApi();
    api.tree.mockResolvedValueOnce({
      ok: true,
      data: {
        headSha: NEW_SHA,
        path: '',
        entries: listings[''],
        truncated: false,
      },
    });
    await setup(api);
    await button('Browse repository root').click();
    await expect
      .poll(() => alertText())
      .toMatch(/new commits since the page loaded/);
    expect(unchanged().getByText('README.md').query()).toBeNull();
  });

  it('says the PR moved on when the API answers stale_head', async () => {
    const api = fakeApi();
    api.file.mockResolvedValueOnce({
      ok: false,
      error: {
        status: 409,
        code: 'stale_head',
        message: 'moved',
        headSha: NEW_SHA,
      },
    });
    await setup(api);
    await browseRoot();
    await unchanged().getByRole('button', { name: 'README.md' }).click();
    await expect
      .element(page.getByText(/new commits since the page loaded/))
      .toBeVisible();
    expect(contextCard()?.textContent).not.toContain('Try again');
  });

  it('starts over when the head changes, dropping late answers', async () => {
    const api = fakeApi();
    let finish = () => {};
    api.file.mockImplementationOnce(
      (_sha, path) =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              ok: true,
              data: {
                headSha: SHA,
                path,
                kind: 'text',
                content: 'old head',
                size: 8,
              },
            });
        }),
    );
    const { rerender } = await setup(api);
    await browseRoot();
    await unchanged().getByRole('button', { name: 'README.md' }).click();
    await expect.element(page.getByText('Loading file…')).toBeVisible();

    await rerender({ files, contextFiles: { api, headSha: NEW_SHA } });
    await expect.poll(contextCard).toBeNull();
    await expect.element(button('Browse repository root')).toBeVisible();
    finish();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.body.textContent).not.toContain('old head');
    await button('Browse repository root').click();
    expect(api.tree).toHaveBeenLastCalledWith(NEW_SHA, '');
  });

  describe('source highlighting', () => {
    const SOURCE = [
      'const greeting = "<b>hi</b>";',
      '\tif (greeting) {',
      '    // <img src=x onerror="alert(1)">',
      '\t}',
    ].join('\n');
    const LICENSE = 'Plain <i>license</i> text\n  indented line\n';
    const LARGE_LINES = 3000;
    const large = Array.from(
      { length: LARGE_LINES },
      (_, i) => `export const value${i + 1} = ${i + 1};`,
    ).join('\n');

    const sourceRows = () => [
      ...(contextCard()?.querySelectorAll<HTMLElement>('.row') ?? []),
    ];
    const rowText = () =>
      sourceRows().map((row) => [
        row.querySelector('.ln')?.textContent,
        row.querySelector('.text')?.textContent,
      ]);
    const cardTokens = () =>
      contextCard()?.querySelectorAll('.token').length ?? 0;
    // The changed files' diffs use the same highlighter, so once they show
    // tokens it has had time to reach the open file too.
    const diffTokens = () =>
      document.querySelectorAll('details .diff-line .token').length;

    async function open(name: string) {
      await unchanged().getByRole('button', { name, exact: true }).click();
    }

    it('highlights a supported language as text, keeping whitespace, numbering and read-only', async () => {
      const { api, viewed } = await setup(
        fakeApi({ 'src/util.ts': `${SOURCE}\n` }),
      );
      await button('Browse all files in src').click();
      await open('util.ts');
      expect(api.file).toHaveBeenCalledExactlyOnceWith(SHA, 'src/util.ts');
      const expected = SOURCE.split('\n').map((line, i) => [`${i + 1}`, line]);
      await expect.poll(rowText).toEqual(expected);

      await expect.poll(cardTokens, { timeout: 10_000 }).toBeGreaterThan(0);
      // Same text, same line numbers, same whitespace after highlighting.
      expect(rowText()).toEqual(expected);
      const card = contextCard() as HTMLElement;
      expect(card.querySelector('b, img')).toBeNull();
      const token = card.querySelector('.token') as HTMLElement;
      expect(token.style.getPropertyValue('--token-light')).toMatch(
        /^#[0-9a-f]{6}$/,
      );
      const source = card.querySelector('.source') as HTMLElement;
      expect(getComputedStyle(source).fontFamily).toContain('Geist Mono');
      expect(
        getComputedStyle(card.querySelector('.text') as HTMLElement).whiteSpace,
      ).toBe('pre');

      // Still not a diff.
      expect(card.querySelector('input')).toBeNull();
      expect(card.querySelector('details')).toBeNull();
      expect(card.textContent).not.toMatch(/comment/i);
      expect(diffCards()).toBe(4);
      await expect.element(page.getByText(summaryText)).toBeVisible();
      await page.getByRole('checkbox', { name: 'Viewed: z.ts' }).click();
      expect(viewed.save).toHaveBeenCalledExactlyOnceWith('z.ts', true);
      expect(cardTokens()).toBeGreaterThan(0);
    });

    it('leaves a file without a grammar as plain, escaped text', async () => {
      await setup(fakeApi({ LICENSE }));
      await browseRoot();
      await open('LICENSE');
      await expect.poll(rowText).toEqual([
        ['1', 'Plain <i>license</i> text'],
        ['2', '  indented line'],
      ]);
      await expect.poll(diffTokens, { timeout: 10_000 }).toBeGreaterThan(0);
      expect(cardTokens()).toBe(0);
      expect(contextCard()?.querySelector('i')).toBeNull();
    });

    it('drops late tokens when switching away from a large file mid-highlight', async () => {
      await setup(fakeApi({ 'src/util.ts': large, LICENSE }));
      await button('Browse all files in src').click();
      await open('util.ts');
      // Every line of a large file is there and numbered, as plain text first.
      await expect.poll(() => sourceRows().length).toBe(LARGE_LINES);
      expect(rowText().at(-1)).toEqual([
        `${LARGE_LINES}`,
        `export const value${LARGE_LINES} = ${LARGE_LINES};`,
      ]);
      await expect.poll(cardTokens, { timeout: 10_000 }).toBeGreaterThan(0);

      await browseRoot();
      await open('LICENSE');
      await expect.poll(() => sourceRows().length).toBe(2);
      // Give an unstopped run on the large file time to land anywhere.
      await new Promise((r) => setTimeout(r, 500));
      expect(cardTokens()).toBe(0);
      expect(contextCard()?.textContent).not.toContain('value');
      expect(contextCard()?.textContent).toContain('LICENSE');

      // Back on the large file it highlights afresh, through to the last line.
      await button('Browse all files in src').click();
      await open('util.ts');
      await expect
        .poll(
          () => sourceRows().at(-1)?.querySelectorAll('.token').length ?? 0,
          { timeout: 20_000 },
        )
        .toBeGreaterThan(0);
      expect(rowText().at(-1)?.[1]).toBe(
        `export const value${LARGE_LINES} = ${LARGE_LINES};`,
      );
    });
  });
});
