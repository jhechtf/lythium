import type {
  DiffFile,
  GenerateGroupsResponse,
  ReviewGroup,
  ReviewGroupsResponse,
} from '@lythium/api/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import GuidedReview from '#components/guidedReview/guidedReview.svelte';
import { GroupingEditor } from '#lib/review/groupingEditor.svelte.ts';
import type { ApiResult, GuidedApi } from '#lib/review/guidedApi.ts';
import { GuidedReviewState } from '#lib/review/guidedReview.svelte.ts';

const HEAD = 'head1';

const file = (
  filename: string,
  patch: string | undefined,
  status: DiffFile['status'] = 'modified',
): DiffFile => ({
  filename,
  status,
  additions: 2,
  deletions: 1,
  changes: 3,
  patch,
});

const files = [
  file('src/api.ts', '@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+extra\n three'),
  file('README.md', '@@ -1 +1 @@\n-old docs\n+new docs'),
  file('old.ts', '@@ -1 +0,0 @@\n-gone', 'removed'),
];

const saved = (id: number, name: string, paths: string[]): ReviewGroup => ({
  id,
  name,
  description: null,
  position: id,
  source: 'manual',
  createdBy: 1,
  files: paths.map((path) => ({ path, startLine: null, endLine: null })),
});

const groupsData = (groups: ReviewGroup[]): ReviewGroupsResponse => {
  const used = new Set(groups.flatMap((g) => g.files.map((f) => f.path)));
  return {
    headSha: HEAD,
    groups,
    unassigned: files.map((f) => f.filename).filter((p) => !used.has(p)),
    totalFiles: files.length,
    canEdit: true,
  };
};

const fallbackPreview: GenerateGroupsResponse = {
  headSha: HEAD,
  strategy: 'feature',
  granularity: 'balanced',
  groups: [
    {
      name: 'src',
      description: 'Files in src',
      files: ['src/api.ts'],
      confidence: 100,
    },
    {
      name: 'Other changes',
      description: null,
      files: ['README.md', 'old.ts'],
      confidence: 50,
    },
  ],
  generatedBy: 'directory',
  model: null,
  fallbackReason: 'not_configured',
  cached: false,
};

const ok = <T>(data: T): Promise<ApiResult<T>> =>
  Promise.resolve({ ok: true, data });

/** A fake API that keeps groups in memory, like the server does. */
function fakeApi(start: ReviewGroup[], over: Partial<GuidedApi> = {}) {
  let groups = start;
  const api = {
    groups: vi.fn(() => ok(groupsData(groups))),
    progress: vi.fn(() =>
      ok({
        headSha: HEAD,
        groups: { total: 0, reviewed: 0, reviewedIds: [] },
        files: { total: 3, viewed: 0, viewedPaths: [] },
      }),
    ),
    comments: vi.fn(() =>
      ok({ headSha: HEAD, files: [], pendingReview: null, truncated: false }),
    ),
    setGroupReviewed: vi.fn(),
    createComment: vi.fn(),
    reply: vi.fn(),
    submitReview: vi.fn(),
    generateGroups: vi.fn(() => ok(fallbackPreview)),
    replaceGroups: vi.fn(
      async (req: Parameters<GuidedApi['replaceGroups']>[0]) => {
        groups = req.groups.map((g, i) =>
          saved(
            100 + i,
            g.name,
            (g.files ?? []).map((f) => f.path),
          ),
        );
        return { ok: true as const, data: groupsData(groups) };
      },
    ),
    createGroup: vi.fn(async (req: { name: string }) => {
      const g = saved(50 + groups.length, req.name, []);
      groups = [...groups, g];
      return { ok: true as const, data: g };
    }),
    updateGroup: vi.fn(
      async (id: number, req: Parameters<GuidedApi['updateGroup']>[1]) => {
        groups = groups.map((g) =>
          g.id === id
            ? {
                ...g,
                files: [
                  ...g.files,
                  ...(req.addFiles ?? []).map((f) => ({
                    path: f.path,
                    startLine: f.startLine ?? null,
                    endLine: f.endLine ?? null,
                  })),
                ],
              }
            : g,
        );
        const g = groups.find((x) => x.id === id) as ReviewGroup;
        return { ok: true as const, data: g };
      },
    ),
    ...over,
  };
  return api as unknown as GuidedApi & typeof api;
}

async function setup(api: GuidedApi) {
  const review = new GuidedReviewState(api, HEAD);
  await review.load();
  const grouping = new GroupingEditor(review);
  await render(GuidedReview, { files, review, grouping });
  return { review, grouping };
}

const button = (name: string | RegExp) => page.getByRole('button', { name });
const sidebar = () => page.getByRole('navigation', { name: 'Review groups' });

beforeEach(() => page.viewport(1280, 900));

describe('grouping panels', () => {
  it('previews guided groups, says they are a fallback, and cancels without saving', async () => {
    const api = fakeApi([]);
    await setup(api);
    await button('Generate with AI').click();
    await expect
      .element(page.getByRole('tab', { name: 'AI Guided Clustering' }))
      .toHaveAttribute('aria-selected', 'true');

    await button('Generate preview').click();
    await expect.element(page.getByText('Directory fallback')).toBeVisible();
    await expect
      .element(page.getByText(/directory grouping, not AI/))
      .toBeVisible();
    await expect.element(page.getByText('100% match confidence')).toBeVisible();

    await button('Regenerate').click();
    expect(api.generateGroups).toHaveBeenLastCalledWith({
      strategy: 'feature',
      granularity: 'balanced',
      regenerate: true,
    });

    await button('Cancel').click();
    expect(api.replaceGroups).not.toHaveBeenCalled();
    await expect.element(button('Generate with AI')).toBeVisible();
  });

  it('asks before replacing saved groups, then shows the saved result', async () => {
    const api = fakeApi([saved(1, 'Hand made', ['src/api.ts'])]);
    await setup(api);
    await expect.element(sidebar()).toBeVisible();
    await button('Edit groups').click();
    await button('Generate preview').click();
    await expect
      .element(page.getByText(/Accepting replaces the 1 saved review group/))
      .toBeVisible();

    await button('Generate Guided Diff').click();
    const confirm = page.getByRole('alertdialog');
    await expect.element(confirm).toBeVisible();
    expect(api.replaceGroups).not.toHaveBeenCalled();

    await button('Keep current groups').click();
    await expect.element(confirm).not.toBeInTheDocument();
    expect(api.replaceGroups).not.toHaveBeenCalled();

    await button('Generate Guided Diff').click();
    await button('Replace groups').click();
    await expect.element(sidebar()).toBeVisible();
    expect(api.replaceGroups).toHaveBeenCalledOnce();
    await expect.element(sidebar().getByText('Other changes')).toBeVisible();
    await expect
      .element(sidebar().getByText('Hand made'))
      .not.toBeInTheDocument();
  });

  it('keeps the saved groups and says so when accepting fails', async () => {
    const api = fakeApi([], {
      replaceGroups: vi.fn(() =>
        Promise.resolve({
          ok: false as const,
          error: {
            status: 409,
            message: 'The PR changed while loading; retry',
          },
        }),
      ),
    });
    await setup(api);
    await button('Generate with AI').click();
    await button('Generate preview').click();
    await button('Generate Guided Diff').click();
    await expect
      .element(page.getByText(/The groups weren't saved: .*new commits/))
      .toBeVisible();
    await expect
      .element(
        page.getByText('Your current groups are unchanged.', { exact: false }),
      )
      .toBeVisible();
  });

  it('creates a group and adds a whole file and a line range to it', async () => {
    const api = fakeApi([]);
    await setup(api);
    await button('Group manually').click();
    await expect
      .element(page.getByRole('tab', { name: 'Manual Grouping' }))
      .toHaveAttribute('aria-selected', 'true');
    expect(api.generateGroups).not.toHaveBeenCalled();

    await page.getByRole('textbox', { name: 'New group name' }).fill('Backend');
    await button('Add Group').click();
    await expect.element(page.getByText('Created “Backend”.')).toBeVisible();

    await page.getByRole('checkbox', { name: 'Select README.md' }).click();
    await page.getByRole('switch', { name: 'Select lines' }).click();
    await button('Diff preview of src/api.ts').click();
    await button('Line 2 of src/api.ts').click();
    await button('Line 3 of src/api.ts').click();
    await expect.element(page.getByText('L2–L3')).toBeVisible();

    await button(/Add 2 selected to Backend/).click();
    expect(api.updateGroup).toHaveBeenCalledWith(50, {
      addFiles: [
        { path: 'README.md' },
        { path: 'src/api.ts', startLine: 2, endLine: 3 },
      ],
    });
    await expect
      .element(page.getByText('Added 2 selections to “Backend”.'))
      .toBeVisible();

    await button('Done').click();
    await expect.element(sidebar().getByText('Backend')).toBeVisible();
  });

  it('only lets a deleted file be added whole', async () => {
    await setup(fakeApi([]));
    await button('Group manually').click();
    await page.getByRole('switch', { name: 'Select lines' }).click();
    await button('Diff preview of old.ts').click();
    await expect
      .element(page.getByText('Deleted files can only be added whole.'))
      .toBeVisible();
    expect(
      document.querySelector('[aria-label="Line 1 of old.ts"]'),
    ).toBeNull();
  });

  it('turns editing off when the API says the reviewer may not change groups', async () => {
    const api = fakeApi([saved(1, 'Hand made', ['src/api.ts'])], {
      generateGroups: vi.fn(() =>
        Promise.resolve({
          ok: false as const,
          error: { status: 403, message: 'Only the PR author…' },
        }),
      ),
    });
    await setup(api);
    await button('Edit groups').click();
    await button('Generate preview').click();
    await expect
      .element(page.getByText(/You can still review the saved groups/))
      .toBeVisible();
    await expect.element(button('Generate preview')).toBeDisabled();
    await page.getByRole('tab', { name: 'Manual Grouping' }).click();
    await expect.element(button('Add Group')).toBeDisabled();
    await button('Done').click();
    await expect.element(sidebar().getByText('Hand made')).toBeVisible();
  });
});
