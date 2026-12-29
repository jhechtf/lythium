import type {
  GenerateGroupsResponse,
  ReviewGroup,
  ReviewGroupsResponse,
} from '@lythium/api/types';
import { describe, expect, it, vi } from 'vitest';
import { GroupingEditor } from './groupingEditor.svelte.ts';
import type { ApiResult, GuidedApi } from './guidedApi.ts';
import { GuidedReviewState } from './guidedReview.svelte.ts';

const HEAD = 'head1';

const group = (over: Partial<ReviewGroup> = {}): ReviewGroup => ({
  id: 1,
  name: 'Existing',
  description: null,
  position: 0,
  source: 'manual',
  createdBy: 1,
  files: [{ path: 'a.ts', startLine: null, endLine: null }],
  ...over,
});

const groupsData = (
  groups: ReviewGroup[] = [group()],
  headSha = HEAD,
): ReviewGroupsResponse => ({
  headSha,
  groups,
  unassigned: ['b.ts'],
  totalFiles: 2,
  canEdit: true,
});

const previewData = (
  over: Partial<GenerateGroupsResponse> = {},
): GenerateGroupsResponse => ({
  headSha: HEAD,
  strategy: 'feature',
  granularity: 'balanced',
  groups: [
    { name: 'All', description: null, files: ['a.ts', 'b.ts'], confidence: 90 },
  ],
  generatedBy: 'model',
  model: 'm',
  fallbackReason: null,
  cached: false,
  ...over,
});

const ok = <T>(data: T): Promise<ApiResult<T>> =>
  Promise.resolve({ ok: true, data });
const fail = (status: number, message = 'nope') =>
  Promise.resolve({ ok: false as const, error: { status, message } });

function setup(api: Partial<GuidedApi> = {}, groups = groupsData()) {
  const full = {
    groups: vi.fn(() => ok(groups)),
    progress: vi.fn(),
    comments: vi.fn(),
    setGroupReviewed: vi.fn(),
    createComment: vi.fn(),
    reply: vi.fn(),
    submitReview: vi.fn(),
    generateGroups: vi.fn(() => ok(previewData())),
    replaceGroups: vi.fn(() =>
      ok(groupsData([group({ id: 9, name: 'All', source: 'ai' })])),
    ),
    createGroup: vi.fn(() => ok(group({ id: 3, name: 'New', files: [] }))),
    updateGroup: vi.fn(() => ok(group())),
    ...api,
  } as unknown as GuidedApi;
  const review = new GuidedReviewState(full, HEAD);
  review.groups = { state: 'ready', data: groups };
  return { api: full, review, editor: new GroupingEditor(review) };
}

describe('GroupingEditor: guided', () => {
  it('generates a preview with the chosen settings and saves nothing', async () => {
    const { api, editor } = setup();
    editor.strategy = 'layer';
    editor.granularity = 'fine';
    await editor.generate();
    expect(api.generateGroups).toHaveBeenCalledWith({
      strategy: 'layer',
      granularity: 'fine',
    });
    expect(editor.preview?.groups).toHaveLength(1);
    expect(api.replaceGroups).not.toHaveBeenCalled();
  });

  it('asks the API for a fresh preview on regenerate', async () => {
    const { api, editor } = setup();
    await editor.generate(true);
    expect(api.generateGroups).toHaveBeenCalledWith({
      strategy: 'feature',
      granularity: 'balanced',
      regenerate: true,
    });
  });

  it('drops a generation that finishes after cancel', async () => {
    let finish!: (r: ApiResult<GenerateGroupsResponse>) => void;
    const { editor } = setup({
      generateGroups: vi.fn(
        () =>
          new Promise<ApiResult<GenerateGroupsResponse>>((r) => {
            finish = r;
          }),
      ),
    });
    const running = editor.generate();
    expect(editor.generating).toBe(true);
    editor.discardPreview();
    finish({ ok: true, data: previewData() });
    await running;
    expect(editor.preview).toBeNull();
    expect(editor.generating).toBe(false);
  });

  it('confirms before replacing saved groups, then shows what was saved', async () => {
    const { api, review, editor } = setup();
    await editor.generate();
    expect(await editor.accept()).toBe(false);
    expect(editor.confirmingReplace).toBe(true);
    expect(api.replaceGroups).not.toHaveBeenCalled();

    const saved = groupsData([group({ id: 9, name: 'All', source: 'ai' })]);
    vi.mocked(api.replaceGroups).mockImplementation(() => ok(saved));
    expect(await editor.accept()).toBe(true);
    expect(api.replaceGroups).toHaveBeenCalledWith({
      source: 'ai',
      groups: [
        {
          name: 'All',
          description: null,
          files: [{ path: 'a.ts' }, { path: 'b.ts' }],
        },
      ],
    });
    expect(api.groups).not.toHaveBeenCalled();
    expect(review.groups).toEqual({ state: 'ready', data: saved });
    expect(editor.preview).toBeNull();
  });

  it('saves straight away when there are no groups to replace', async () => {
    const { api, editor } = setup({}, groupsData([]));
    await editor.generate();
    expect(await editor.accept()).toBe(true);
    expect(api.replaceGroups).toHaveBeenCalledOnce();
  });

  it('keeps the saved groups and the preview when saving fails', async () => {
    const before = groupsData();
    const { api, review, editor } = setup(
      { replaceGroups: vi.fn(() => fail(503, 'down')) },
      before,
    );
    await editor.generate();
    await editor.accept();
    expect(await editor.accept()).toBe(false);
    expect(editor.acceptError).toContain('unavailable');
    expect(review.groups).toEqual({ state: 'ready', data: before });
    expect(editor.preview).not.toBeNull();
    expect(api.groups).not.toHaveBeenCalled();
  });

  it('refuses a preview made for another head', async () => {
    const { api, editor } = setup(
      {
        generateGroups: vi.fn(() => ok(previewData({ headSha: 'newer' }))),
      },
      groupsData([]),
    );
    await editor.generate();
    expect(editor.previewStale).toBe(true);
    expect(await editor.accept()).toBe(false);
    expect(editor.acceptError).toContain('other commits');
    expect(api.replaceGroups).not.toHaveBeenCalled();
  });

  it('turns writes off after a permission refusal', async () => {
    const { api, editor } = setup({
      generateGroups: vi.fn(() => fail(403)),
    });
    await editor.generate();
    expect(editor.forbidden).toBe(true);
    expect(editor.generateError).toContain('push access');
    await editor.generate();
    expect(api.generateGroups).toHaveBeenCalledOnce();
  });

  it('does nothing while the page shows an older head', async () => {
    const { api, editor } = setup({}, groupsData([], 'newer'));
    await editor.generate();
    expect(api.generateGroups).not.toHaveBeenCalled();
  });
});

describe('GroupingEditor: manual', () => {
  it('creates a named group and reloads the saved groups', async () => {
    const { api, editor } = setup();
    expect(await editor.createGroup('  New  ')).toBe(3);
    expect(api.createGroup).toHaveBeenCalledWith({ name: 'New' });
    expect(api.groups).toHaveBeenCalledOnce();
    expect(editor.manualNotice).toContain('New');
  });

  it('adds whole files and new-file ranges to a group', async () => {
    const { api, editor } = setup();
    editor.pick('a.ts');
    editor.pick('b.ts', { start: 3, end: 7 });
    expect(await editor.addPicksTo(1)).toBe(true);
    expect(api.updateGroup).toHaveBeenCalledWith(1, {
      addFiles: [{ path: 'a.ts' }, { path: 'b.ts', startLine: 3, endLine: 7 }],
    });
    expect(editor.picks.size).toBe(0);
    expect(api.groups).toHaveBeenCalledOnce();
  });

  it('keeps the picks and reports nothing saved when the API refuses', async () => {
    const { api, editor } = setup({
      updateGroup: vi.fn(() =>
        fail(400, 'old.ts: a line range needs a file the PR keeps'),
      ),
    });
    editor.pick('old.ts', { start: 1, end: 2 });
    expect(await editor.addPicksTo(1)).toBe(false);
    expect(editor.manualError).toContain('line range');
    expect(editor.manualNotice).toBeNull();
    expect(editor.picks.size).toBe(1);
    expect(api.groups).not.toHaveBeenCalled();
  });

  it('does not send a range it can tell is wrong', async () => {
    const { api, editor } = setup();
    editor.pick('a.ts', { start: 9, end: 2 });
    expect(await editor.addPicksTo(1)).toBe(false);
    expect(editor.manualError).toContain('a.ts');
    expect(api.updateGroup).not.toHaveBeenCalled();
  });
});
