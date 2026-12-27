import type {
  DiffFile,
  PendingReview,
  ReviewCommentsResponse,
  ReviewGroupsResponse,
  ReviewProgressResponse,
  ReviewThread,
  SubmitReviewResponse,
} from '@lythium/api/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import { GroupingEditor } from '#lib/review/groupingEditor.svelte.ts';
import type { ApiResult, GuidedApi } from '#lib/review/guidedApi.ts';
import { GuidedReviewState } from '#lib/review/guidedReview.svelte.ts';
import GuidedReview from './guidedReview.svelte';

const HEAD = 'head1';

const file = (filename: string, patch: string): DiffFile => ({
  filename,
  status: 'modified',
  additions: 1,
  deletions: 1,
  changes: 2,
  patch,
});

const files = [
  file('src/api.ts', '@@ -1,4 +1,4 @@\n one\n-two\n+TWO\n three\n-four\n+FOUR'),
  file('src/ui.ts', '@@ -1 +1 @@\n-old ui\n+new ui'),
  file('README.md', '@@ -1 +1 @@\n-old docs\n+new docs'),
];

const groupsData = (): ReviewGroupsResponse => ({
  headSha: HEAD,
  totalFiles: 3,
  canEdit: true,
  unassigned: ['README.md'],
  groups: [
    {
      id: 20,
      name: 'User interface',
      description: 'Second, by position',
      position: 1,
      source: 'manual',
      createdBy: 1,
      files: [{ path: 'src/ui.ts', startLine: null, endLine: null }],
    },
    {
      id: 10,
      name: 'API changes',
      description: 'First, by position',
      position: 0,
      source: 'manual',
      createdBy: 1,
      files: [{ path: 'src/api.ts', startLine: 2, endLine: 2 }],
    },
  ],
});

const progressData = (reviewedIds: number[] = []): ReviewProgressResponse => ({
  headSha: HEAD,
  groups: { total: 2, reviewed: reviewedIds.length, reviewedIds },
  files: { total: 3, viewed: 0, viewedPaths: [] },
});

const thread: ReviewThread = {
  id: 'PRRT_1',
  path: 'src/api.ts',
  side: 'RIGHT',
  line: 2,
  startSide: null,
  startLine: null,
  originalLine: 2,
  originalStartLine: null,
  subjectType: 'LINE',
  isOutdated: false,
  isResolved: false,
  viewerCanReply: true,
  diffHunk: null,
  pending: false,
  comments: [
    {
      id: 'PRRC_1',
      author: { login: 'octocat', id: 1, avatarUrl: null },
      body: '<img src=x onerror=alert(1)> Why uppercase?',
      createdAt: '2026-01-02T03:04:05Z',
      updatedAt: '2026-01-02T03:04:05Z',
      lastEditedAt: null,
      pending: false,
      reviewId: 'PRR_1',
      replyToId: null,
      htmlUrl: null,
      viewerDidAuthor: false,
      viewerCanUpdate: false,
      viewerCanDelete: false,
    },
  ],
};

const commentsData = (): ReviewCommentsResponse => ({
  headSha: HEAD,
  files: [{ path: 'src/api.ts', threads: [thread] }],
  pendingReview: null,
  truncated: false,
});

const ok = <T>(data: T): Promise<ApiResult<T>> =>
  Promise.resolve({ ok: true, data });
const fail = (status: number, message: string, code?: string) =>
  Promise.resolve({
    ok: false as const,
    error: { status, message, code },
  });

function fakeApi(over: Partial<GuidedApi> = {}): GuidedApi {
  return {
    groups: vi.fn(() => ok(groupsData())),
    progress: vi.fn(() => ok(progressData())),
    comments: vi.fn(() => ok(commentsData())),
    setGroupReviewed: vi.fn(() => ok(undefined)),
    createComment: vi.fn(),
    reply: vi.fn(),
    submitReview: vi.fn(),
    ...over,
  } as GuidedApi;
}

async function setup(api: GuidedApi, headSha = HEAD) {
  const review = new GuidedReviewState(api, headSha);
  await review.load();
  const screen = await render(GuidedReview, { files, review });
  return { review, screen };
}

const sidebar = () => page.getByRole('navigation', { name: 'Review groups' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const loadingText = () =>
  page.getByRole('status').filter({ hasText: 'Loading review groups…' });

beforeEach(() => page.viewport(1280, 900));

describe('GuidedReview', () => {
  it('shows a skeleton of the groups while they load, then the groups', async () => {
    const groups = deferred<ApiResult<ReviewGroupsResponse>>();
    const review = new GuidedReviewState(
      fakeApi({ groups: vi.fn(() => groups.promise) }),
      HEAD,
    );
    const loaded = review.load();
    await render(GuidedReview, { files, review });

    await expect.element(loadingText()).toBeInTheDocument();
    const bars = document.querySelectorAll('.skeleton');
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) {
      expect(bar.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    expect(
      document.querySelector('nav[aria-label="Review groups"]'),
    ).toBeNull();
    expect(document.getElementById('file-src/api.ts')).toBeNull();

    groups.resolve({ ok: true, data: groupsData() });
    await loaded;
    await expect.element(sidebar()).toBeVisible();
    await expect.element(loadingText()).not.toBeInTheDocument();
    expect(document.querySelectorAll('.skeleton')).toHaveLength(0);
  });

  it('keeps the file tree on screen while retrying failed groups', async () => {
    const retry = deferred<ApiResult<ReviewGroupsResponse>>();
    const groups = vi
      .fn<GuidedApi['groups']>()
      .mockImplementationOnce(() => fail(502, 'Upstream error'))
      .mockImplementationOnce(() => retry.promise)
      .mockImplementation(() => ok(groupsData()));
    await setup(fakeApi({ groups }));
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect.element(loadingText()).toBeInTheDocument();
    expect(document.getElementById('file-src/api.ts')).not.toBeNull();
    expect(document.querySelectorAll('.skeleton')).toHaveLength(0);

    retry.resolve({ ok: false, error: { status: 502, message: 'Still down' } });
    await expect
      .element(page.getByText(/Review groups couldn't be loaded: Still down/))
      .toBeVisible();
    expect(document.getElementById('file-src/api.ts')).not.toBeNull();

    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.element(sidebar()).toBeVisible();
  });

  it('lists groups in saved order and opens the first unreviewed one', async () => {
    await setup(fakeApi());
    const items = [
      ...document.querySelectorAll('nav[aria-label="Review groups"] li'),
    ].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(items).toEqual([
      'API changes Current 1',
      'User interface Pending 1',
      'Unassigned changes Pending 1',
    ]);
    await expect
      .element(page.getByRole('heading', { name: 'API changes' }))
      .toBeVisible();
    await expect.element(page.getByText('Group 1 of 2')).toBeVisible();
  });

  it("shows only the group's line range, with old and new line numbers", async () => {
    await setup(fakeApi());
    const lines = [
      ...document.querySelectorAll('.group-file-card .diff-line'),
    ].map((row) => row.textContent?.replace(/\s+/g, ' ').trim());
    expect(lines).toEqual(['2 - two', '2 + TWO']);
    await expect
      .element(page.getByText('Lines 2–2 of the new file'))
      .toBeVisible();
  });

  it('shows threads inline as text, never as HTML', async () => {
    await setup(fakeApi());
    await expect
      .element(page.getByText('<img src=x onerror=alert(1)> Why uppercase?'))
      .toBeVisible();
    expect(document.querySelector('.thread img[src="x"]')).toBeNull();
  });

  it('keeps unassigned files reachable', async () => {
    await setup(fakeApi());
    await sidebar()
      .getByRole('button', { name: /Unassigned changes/ })
      .click();
    await expect
      .element(page.getByRole('heading', { name: 'Unassigned changes' }))
      .toBeVisible();
    await expect.element(page.getByText('new docs')).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: /Mark Group/ }))
      .not.toBeInTheDocument();
  });

  it('switches to the file tree and back', async () => {
    await setup(fakeApi());
    await page.getByRole('button', { name: 'Show all files' }).click();
    expect(document.getElementById('file-README.md')).not.toBeNull();
    await page.getByRole('button', { name: /Back to review groups/ }).click();
    await expect.element(sidebar()).toBeVisible();
  });

  it('shows the file tree without a notice when the PR has no groups', async () => {
    await setup(
      fakeApi({
        groups: vi.fn(() =>
          ok({
            ...groupsData(),
            groups: [],
            unassigned: files.map((f) => f.filename),
          }),
        ),
      }),
    );
    expect(document.getElementById('file-src/api.ts')).not.toBeNull();
    expect(
      document.querySelector('nav[aria-label="Review groups"]'),
    ).toBeNull();
    expect(document.body.textContent).not.toContain("couldn't be loaded");
  });

  it('says when only some comments could be read, in the file tree', async () => {
    await setup(
      fakeApi({
        groups: vi.fn(() =>
          ok({
            ...groupsData(),
            groups: [],
            unassigned: files.map((f) => f.filename),
          }),
        ),
        comments: vi.fn(() => ok({ ...commentsData(), truncated: true })),
      }),
    );
    await expect
      .element(page.getByText(/Only some review comments could be read/))
      .toBeVisible();
  });

  it('falls back to the file tree and says so when groups fail', async () => {
    // (Also: a failed load never invites setting a walkthrough up.)
    const groups = vi
      .fn<GuidedApi['groups']>()
      .mockImplementationOnce(() =>
        fail(503, 'Guided review is not configured'),
      )
      .mockImplementation(() => ok(groupsData()));
    await setup(fakeApi({ groups }));
    await expect
      .element(
        page.getByText(
          /Review groups couldn't be loaded: Guided review is not configured/,
        ),
      )
      .toBeVisible();
    expect(document.getElementById('file-src/api.ts')).not.toBeNull();

    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.element(sidebar()).toBeVisible();
  });

  it('marks a group reviewed and moves on to the next one', async () => {
    const api = fakeApi();
    const { review } = await setup(api);
    await page.getByRole('button', { name: 'Mark Group as Reviewed' }).click();
    expect(api.setGroupReviewed).toHaveBeenCalledWith(10, true);
    await expect
      .element(page.getByRole('heading', { name: 'User interface' }))
      .toBeVisible();
    expect(review.reviewedIds).toEqual([10]);
    await expect
      .element(sidebar().getByRole('button', { name: /API changes/ }))
      .toHaveAttribute('data-status', 'reviewed');
  });

  it('starts after groups reviewed earlier, as read back on reload', async () => {
    await setup(fakeApi({ progress: vi.fn(() => ok(progressData([10]))) }));
    await expect
      .element(page.getByRole('heading', { name: 'User interface' }))
      .toBeVisible();
    await sidebar()
      .getByRole('button', { name: /API changes/ })
      .click();
    await expect
      .element(page.getByRole('button', { name: 'Mark Group as Not Reviewed' }))
      .toBeVisible();
  });

  it('keeps the mark unchanged and says so when saving fails', async () => {
    const api = fakeApi({
      setGroupReviewed: vi.fn(() =>
        fail(502, 'Could not save the review mark'),
      ),
    });
    const { review } = await setup(api);
    await page.getByRole('button', { name: 'Mark Group as Reviewed' }).click();
    await expect
      .element(page.getByText(/The review mark wasn't saved: Could not save/))
      .toBeVisible();
    expect(review.reviewedIds).toEqual([]);
    await expect
      .element(page.getByRole('heading', { name: 'API changes' }))
      .toBeVisible();
  });

  it('pauses writes when the PR has a newer head than the diff', async () => {
    const api = fakeApi({
      groups: vi.fn(() => ok({ ...groupsData(), headSha: 'head2' })),
    });
    const { review } = await setup(api, HEAD);
    expect(review.stale).toBe(true);
    await expect
      .element(page.getByText(/has new commits since the page loaded/))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Mark Group as Reviewed' }))
      .toBeDisabled();
    expect(await review.setReviewed(10, true)).toBe(false);
    expect(api.setGroupReviewed).not.toHaveBeenCalled();
    expect(document.querySelector('.group-file-card .add')).toBeNull();
  });

  it('says so when progress or comments fail, and keeps the diff readable', async () => {
    await setup(
      fakeApi({
        progress: vi.fn(() => fail(502, 'Could not load your review progress')),
        comments: vi.fn(() => fail(403, 'GitHub denied access')),
      }),
    );
    await expect
      .element(page.getByText(/Your review progress couldn't be loaded/))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          /Review comments couldn't be loaded: GitHub denied access/,
        ),
      )
      .toBeVisible();
    await expect.element(page.getByText('TWO')).toBeVisible();
  });
});

describe('walkthrough invitation', () => {
  const empty = (over: Partial<ReviewGroupsResponse> = {}) =>
    fakeApi({
      generateGroups: vi.fn(),
      groups: vi.fn(() =>
        ok({
          ...groupsData(),
          groups: [],
          unassigned: files.map((f) => f.filename),
          ...over,
        }),
      ),
    });

  const invite = () =>
    page.getByRole('heading', {
      name: 'Would you like to create a guided walkthrough for this PR?',
    });

  async function show(
    api: GuidedApi,
    props: { author?: string | null; dismissScope?: string } = {},
    headSha = HEAD,
  ) {
    const review = new GuidedReviewState(api, headSha);
    await review.load();
    const grouping = new GroupingEditor(review);
    const screen = await render(GuidedReview, {
      files,
      review,
      grouping,
      ...props,
    });
    return { review, grouping, screen };
  }

  beforeEach(() => localStorage.clear());

  it('invites the author or a writer, above the normal diff, without generating', async () => {
    const api = empty();
    await show(api);
    await expect.element(invite()).toBeVisible();
    expect(document.getElementById('file-src/api.ts')).not.toBeNull();
    expect(api.generateGroups).not.toHaveBeenCalled();
  });

  it('opens the AI panel only when asked, and still waits for Generate', async () => {
    const api = empty();
    const { grouping } = await show(api);
    await page.getByRole('button', { name: 'Generate with AI' }).click();
    expect(grouping.mode).toBe('guided');
    await expect
      .element(page.getByRole('tab', { name: 'AI Guided Clustering' }))
      .toHaveAttribute('aria-selected', 'true');
    expect(api.generateGroups).not.toHaveBeenCalled();
  });

  it('opens the manual panel', async () => {
    const { grouping } = await show(empty());
    await page.getByRole('button', { name: 'Group manually' }).click();
    expect(grouping.mode).toBe('manual');
    await expect
      .element(page.getByRole('tab', { name: 'Manual Grouping' }))
      .toHaveAttribute('aria-selected', 'true');
  });

  it('explains instead to a reader without write access', async () => {
    await show(empty({ canEdit: false }), { author: 'octocat' });
    const note = page.getByRole('region', { name: 'No guided walkthrough' });
    await expect.element(note).toBeVisible();
    expect(note.element().textContent?.replace(/\s+/g, ' ').trim()).toBe(
      "@octocat hasn't created a guided walkthrough for this pull request. Ask them or someone with write access to this repository if you'd like one.",
    );
    await expect.element(invite()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', { name: 'Generate with AI' }))
      .not.toBeInTheDocument();
  });

  it('explains without a name while the author is unknown', async () => {
    await show(empty({ canEdit: false }));
    const note = page.getByRole('region', { name: 'No guided walkthrough' });
    await expect.element(note).toBeVisible();
    expect(note.element().textContent?.replace(/\s+/g, ' ')).toContain(
      'Ask its author or someone with write access to this repository',
    );
  });

  it('shows saved groups, not the invitation', async () => {
    await show(fakeApi());
    await expect.element(sidebar()).toBeVisible();
    await expect.element(invite()).not.toBeInTheDocument();
  });

  it('never invites after a failed load, including 503', async () => {
    for (const status of [503, 502]) {
      const { screen } = await show(
        fakeApi({ groups: vi.fn(() => fail(status, 'Unavailable')) }),
      );
      await expect
        .element(page.getByText(/Review groups couldn't be loaded/))
        .toBeVisible();
      expect(document.body.textContent).not.toContain('guided walkthrough');
      expect(document.getElementById('file-src/api.ts')).not.toBeNull();
      screen.unmount();
    }
  });

  it('waits for groups of the head on screen', async () => {
    await show(empty({ headSha: 'head2' }));
    expect(document.getElementById('file-src/api.ts')).not.toBeNull();
    await expect.element(invite()).not.toBeInTheDocument();
  });

  it('keeps setup reachable after a dismissal and a reload', async () => {
    const scope = 'acme/web#7';
    const create = page.getByRole('button', { name: 'Create review groups' });
    const first = await show(empty(), { dismissScope: scope });
    await expect.element(create).not.toBeInTheDocument();
    await page
      .getByRole('button', { name: 'Dismiss walkthrough invitation' })
      .click();
    await expect.element(create).toBeVisible();
    first.screen.unmount();

    await show(empty(), { dismissScope: scope });
    await create.click();
    await expect
      .element(page.getByRole('tab', { name: 'Manual Grouping' }))
      .toBeVisible();
  });

  it('offers no setup to a reader who dismissed the note', async () => {
    await show(empty({ canEdit: false }));
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect
      .element(page.getByRole('button', { name: 'Dismiss' }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', { name: 'Create review groups' }))
      .not.toBeInTheDocument();
  });

  it('remembers a dismissal for this PR and head only', async () => {
    const scope = 'acme/web#7';
    const first = await show(empty(), { dismissScope: scope });
    await page
      .getByRole('button', { name: 'Dismiss walkthrough invitation' })
      .click();
    await expect.element(invite()).not.toBeInTheDocument();
    expect(document.getElementById('file-src/api.ts')).not.toBeNull();
    first.screen.unmount();

    // Same PR and head after a reload: still dismissed.
    const again = await show(empty(), { dismissScope: scope });
    expect(document.body.textContent).not.toContain('guided walkthrough');
    again.screen.unmount();

    // Another PR: its own invitation.
    const other = await show(empty(), { dismissScope: 'acme/web#8' });
    await expect.element(invite()).toBeVisible();
    other.screen.unmount();

    // A fresh push: groups start over, and so does the invitation.
    await show(empty({ headSha: 'head2' }), { dismissScope: scope }, 'head2');
    await expect.element(invite()).toBeVisible();
  });
});

describe('GuidedReviewState comments and Finish Review', () => {
  it('keeps a new comment pending, pinned to the diff head', async () => {
    const created = { ...thread, id: 'PRRT_2', pending: true, line: 1 };
    const pendingReview = { id: 'PRR_9', commitId: HEAD, commentCount: 1 };
    const api = fakeApi({
      createComment: vi.fn(() => ok({ thread: created, pendingReview })),
    });
    const review = new GuidedReviewState(api, HEAD);
    await review.load();
    const result = await review.addComment({
      path: 'src/api.ts',
      line: 1,
      side: 'RIGHT',
      body: 'Nit',
    });
    expect(result.ok).toBe(true);
    expect(api.createComment).toHaveBeenCalledWith({
      path: 'src/api.ts',
      line: 1,
      side: 'RIGHT',
      body: 'Nit',
      commitId: HEAD,
    });
    expect(api.submitReview).not.toHaveBeenCalled();
    const data =
      review.comments.state === 'ready' ? review.comments.data : null;
    expect(data?.pendingReview).toEqual(pendingReview);
    expect(data?.files[0].threads.map((t) => t.id)).toEqual([
      'PRRT_1',
      'PRRT_2',
    ]);
  });

  it('does not lose a comment saved while the threads first load', async () => {
    const created = { ...thread, id: 'PRRT_2', pending: true, line: 1 };
    const pendingReview = { id: 'PRR_9', commitId: HEAD, commentCount: 1 };
    const before = commentsData();
    const after = {
      ...before,
      files: [{ ...before.files[0], threads: [thread, created] }],
      pendingReview,
    };
    let answerFirst = () => {};
    const comments = vi
      .fn<GuidedApi['comments']>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerFirst = () => resolve({ ok: true, data: before });
          }),
      )
      .mockImplementation(() => ok(after));
    const api = fakeApi({
      comments,
      createComment: vi.fn(() => ok({ thread: created, pendingReview })),
    });
    const review = new GuidedReviewState(api, HEAD);
    const first = review.loadComments();
    await review.addComment({
      path: 'src/api.ts',
      line: 1,
      side: 'RIGHT',
      body: 'Nit',
    });
    await vi.waitFor(() => expect(review.comments.state).toBe('ready'));
    answerFirst();
    await first;
    expect(review.comments).toEqual({ state: 'ready', data: after });
  });

  it('keeps a saved comment when the refresh after it fails', async () => {
    const created = { ...thread, id: 'PRRT_2', pending: true, line: 1 };
    const pendingReview = { id: 'PRR_9', commitId: HEAD, commentCount: 1 };
    const api = fakeApi({
      createComment: vi.fn(() => ok({ thread: created, pendingReview })),
    });
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    vi.mocked(api.comments).mockImplementation(() => fail(502, 'No answer'));
    const refresh = review.loadComments();
    await review.addComment({
      path: 'src/api.ts',
      line: 1,
      side: 'RIGHT',
      body: 'Nit',
    });
    await refresh;
    await vi.waitFor(() =>
      expect(review.commentsError?.message).toBe('No answer'),
    );
    const ids = () =>
      review.comments.state === 'ready'
        ? review.comments.data.files[0].threads.map((t) => t.id)
        : [];
    expect(ids()).toEqual(['PRRT_1', 'PRRT_2']);
    vi.mocked(api.comments).mockImplementation(() => ok(commentsData()));
    await review.loadComments();
    expect(review.commentsError).toBeNull();
  });

  it('clears pending marks once Finish Review publishes, even if the reload fails', async () => {
    const pendingThread = {
      ...thread,
      pending: true,
      comments: thread.comments.map((c) => ({
        ...c,
        pending: true,
        reviewId: 'PRR_9',
      })),
    };
    const api = fakeApi({
      comments: vi.fn(() =>
        ok({
          ...commentsData(),
          files: [{ path: 'src/api.ts', threads: [pendingThread] }],
          pendingReview: { id: 'PRR_9', commitId: HEAD, commentCount: 1 },
        }),
      ),
      submitReview: vi.fn(() =>
        ok({
          id: 1,
          nodeId: null,
          state: 'COMMENTED',
          body: null,
          commitId: HEAD,
          htmlUrl: null,
          submittedAt: null,
          fromPending: true,
        }),
      ),
    });
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    vi.mocked(api.comments).mockImplementation(() => fail(502, 'No answer'));
    await review.finish({ event: 'COMMENT' });
    await vi.waitFor(() =>
      expect(review.commentsError?.message).toBe('No answer'),
    );
    if (review.comments.state !== 'ready') throw new Error('not ready');
    const { data } = review.comments;
    expect(data.pendingReview).toBeNull();
    const [shown] = data.files[0].threads;
    expect(shown.id).toBe(thread.id);
    expect(shown.pending).toBe(false);
    expect(shown.comments.every((c) => !c.pending)).toBe(true);
  });

  it('counts both of two overlapping saves to one pending review', async () => {
    // Both answers saw the draft before the other save: each says 1.
    const draft = { id: 'PRR_9', commitId: HEAD, commentCount: 1 };
    const created = (id: string, line: number) => ({
      ...thread,
      id,
      line,
      pending: true,
      comments: thread.comments.map((c) => ({
        ...c,
        id: `${id}_C`,
        pending: true,
        reviewId: 'PRR_9',
      })),
    });
    const createComment = vi
      .fn<GuidedApi['createComment']>()
      .mockImplementationOnce(() =>
        ok({ thread: created('PRRT_2', 1), pendingReview: draft }),
      )
      .mockImplementationOnce(() =>
        ok({ thread: created('PRRT_3', 2), pendingReview: draft }),
      );
    const review = new GuidedReviewState(fakeApi({ createComment }), HEAD);
    await review.loadComments();
    const save = (line: number) =>
      review.addComment({ path: 'src/api.ts', line, side: 'RIGHT', body: 'x' });
    await Promise.all([save(1), save(2)]);
    if (review.comments.state !== 'ready') throw new Error('not ready');
    expect(review.comments.data.pendingReview?.commentCount).toBe(2);
  });

  it('does not count or show twice a comment a refresh already has', async () => {
    const pendingOf = (id: string, line: number) => ({
      ...thread,
      id,
      line,
      pending: true,
      comments: thread.comments.map((c) => ({
        ...c,
        id: `${id}_C`,
        pending: true,
        reviewId: 'PRR_9',
      })),
    });
    const first = pendingOf('PRRT_1', 4);
    const saved = pendingOf('PRRT_2', 1);
    const snapshot = (threads: ReviewThread[], commentCount: number) => ({
      ...commentsData(),
      files: [{ path: 'src/api.ts', threads }],
      pendingReview: { id: 'PRR_9', commitId: HEAD, commentCount },
    });
    let answer = () => {};
    const api = fakeApi({
      comments: vi.fn(() => ok(snapshot([first], 1))),
      createComment: vi.fn(
        () =>
          new Promise<
            ApiResult<{ thread: ReviewThread; pendingReview: PendingReview }>
          >((resolve) => {
            answer = () =>
              resolve({
                ok: true,
                data: {
                  thread: saved,
                  pendingReview: {
                    id: 'PRR_9',
                    commitId: HEAD,
                    commentCount: 2,
                  },
                },
              });
          }),
      ),
    });
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    const saving = review.addComment({
      path: 'src/api.ts',
      line: 1,
      side: 'RIGHT',
      body: 'x',
    });
    // The refresh sees the comment before its save answers.
    vi.mocked(api.comments).mockImplementation(() =>
      ok(snapshot([first, saved], 2)),
    );
    await review.loadComments();
    answer();
    await saving;
    if (review.comments.state !== 'ready') throw new Error('not ready');
    const { data } = review.comments;
    expect(data.pendingReview?.commentCount).toBe(2);
    expect(data.files[0].threads.map((t) => t.id)).toEqual([
      'PRRT_1',
      'PRRT_2',
    ]);
  });

  it('keeps a comment saved during Finish Review pending', async () => {
    const asPending = (t: typeof thread, id: string, reviewId: string) => ({
      ...t,
      id,
      pending: true,
      comments: t.comments.map((c) => ({ ...c, pending: true, reviewId })),
    });
    const older = asPending(thread, 'PRRT_1', 'PRR_1');
    const newer = { ...asPending(thread, 'PRRT_2', 'PRR_2'), line: 1 };
    const successor = { id: 'PRR_2', commitId: HEAD, commentCount: 1 };
    let answer = () => {};
    const api = fakeApi({
      comments: vi.fn(() =>
        ok({
          ...commentsData(),
          files: [{ path: 'src/api.ts', threads: [older] }],
          pendingReview: { id: 'PRR_1', commitId: HEAD, commentCount: 1 },
        }),
      ),
      createComment: vi.fn(() =>
        ok({ thread: newer, pendingReview: successor }),
      ),
      submitReview: vi.fn(
        () =>
          new Promise<ApiResult<SubmitReviewResponse>>((resolve) => {
            answer = () =>
              resolve({
                ok: true,
                data: {
                  id: 1,
                  nodeId: null,
                  state: 'COMMENTED',
                  body: null,
                  commitId: HEAD,
                  htmlUrl: null,
                  submittedAt: null,
                  fromPending: true,
                },
              });
          }),
      ),
    });
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    vi.mocked(api.comments).mockImplementation(() => fail(502, 'No answer'));
    const finishing = review.finish({ event: 'COMMENT' });
    await review.addComment({
      path: 'src/api.ts',
      line: 1,
      side: 'RIGHT',
      body: 'Late',
    });
    answer();
    await finishing;
    await vi.waitFor(() =>
      expect(review.commentsError?.message).toBe('No answer'),
    );
    if (review.comments.state !== 'ready') throw new Error('not ready');
    const { data } = review.comments;
    expect(data.pendingReview).toEqual(successor);
    const byId = new Map(data.files[0].threads.map((t) => [t.id, t]));
    expect(byId.get('PRRT_1')?.pending).toBe(false);
    expect(byId.get('PRRT_2')?.pending).toBe(true);
    expect(byId.get('PRRT_2')?.comments.every((c) => c.pending)).toBe(true);
  });

  describe('saves that overlap a refresh or Finish Review', () => {
    type Created = ApiResult<{
      thread: ReviewThread;
      pendingReview: PendingReview;
    }>;
    const draft = (commentCount: number, id = 'PRR_9'): PendingReview => ({
      id,
      commitId: HEAD,
      commentCount,
    });
    const pendingThread = (id: string, reviewId = 'PRR_9'): ReviewThread => ({
      ...thread,
      id,
      pending: true,
      comments: [
        { ...thread.comments[0], id: `${id}_C`, pending: true, reviewId },
      ],
    });
    const snapshot = (
      threads: ReviewThread[],
      pendingReview: PendingReview | null,
      truncated = false,
    ): ReviewCommentsResponse => ({
      headSha: HEAD,
      files: [{ path: 'src/api.ts', threads }],
      pendingReview,
      truncated,
    });
    const submitted = (
      nodeId: string | null = null,
    ): Promise<ApiResult<SubmitReviewResponse>> =>
      ok({
        id: 1,
        nodeId,
        state: 'COMMENTED',
        body: null,
        commitId: HEAD,
        htmlUrl: null,
        submittedAt: null,
        fromPending: true,
      });
    const add = (review: GuidedReviewState) =>
      review.addComment({
        path: 'src/api.ts',
        line: 2,
        side: 'RIGHT',
        body: 'x',
      });
    const shown = (review: GuidedReviewState) => {
      if (review.comments.state !== 'ready') throw new Error('not ready');
      const { pendingReview, files } = review.comments.data;
      return { pendingReview, threads: files[0].threads };
    };

    it('counts pending comments a truncated read left out', async () => {
      const createComment = vi
        .fn<GuidedApi['createComment']>()
        .mockImplementationOnce(() =>
          ok({ thread: pendingThread('PRRT_2'), pendingReview: draft(2) }),
        )
        .mockImplementationOnce(() =>
          ok({ thread: pendingThread('PRRT_3'), pendingReview: draft(2) }),
        );
      const comments = vi.fn(() => ok(snapshot([thread], draft(1), true)));
      const review = new GuidedReviewState(
        fakeApi({ comments, createComment }),
        HEAD,
      );
      await review.loadComments();
      await Promise.all([add(review), add(review)]);
      expect(shown(review).pendingReview?.commentCount).toBe(3);
    });

    it('counts two saves once each when their answers arrive in reverse', async () => {
      const first = deferred<Created>();
      const second = deferred<Created>();
      const createComment = vi
        .fn<GuidedApi['createComment']>()
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise);
      const review = new GuidedReviewState(fakeApi({ createComment }), HEAD);
      await review.loadComments();
      const saves = [add(review), add(review)];
      second.resolve({
        ok: true,
        data: { thread: pendingThread('PRRT_3'), pendingReview: draft(2) },
      });
      await saves[1];
      first.resolve({
        ok: true,
        data: { thread: pendingThread('PRRT_2'), pendingReview: draft(1) },
      });
      await saves[0];
      expect(shown(review).pendingReview?.commentCount).toBe(2);
    });

    it('keeps replies a refresh read before the thread was answered', async () => {
      const answer = deferred<Created>();
      const review = new GuidedReviewState(
        fakeApi({ createComment: vi.fn(() => answer.promise) }),
        HEAD,
      );
      await review.loadComments();
      const saving = add(review);
      const saved = pendingThread('PRRT_2');
      const reply = { ...saved.comments[0], id: 'PRRC_reply', body: 'Reply' };
      const refreshed = { ...saved, comments: [...saved.comments, reply] };
      vi.mocked(review.api.comments).mockImplementation(() =>
        ok(snapshot([refreshed], draft(2))),
      );
      await review.loadComments();
      answer.resolve({
        ok: true,
        data: { thread: saved, pendingReview: draft(1) },
      });
      await saving;
      expect(shown(review).threads).toEqual([refreshed]);
      expect(shown(review).pendingReview?.commentCount).toBe(2);
    });

    it('does not bring back a submitted draft when a save answers late', async () => {
      const answer = deferred<Created>();
      const successor = draft(1, 'PRR_10');
      const api = fakeApi({
        comments: vi.fn(() =>
          ok(snapshot([pendingThread('PRRT_1')], draft(1))),
        ),
        createComment: vi.fn(() => answer.promise),
        submitReview: vi.fn(() => submitted()),
      });
      const review = new GuidedReviewState(api, HEAD);
      await review.loadComments();
      const saving = add(review);
      vi.mocked(api.comments).mockImplementation(() =>
        ok(snapshot([pendingThread('PRRT_3', 'PRR_10')], successor)),
      );
      await review.finish({ event: 'COMMENT' });
      await vi.waitFor(() =>
        expect(shown(review).pendingReview).toEqual(successor),
      );
      // Even if the reload that follows fails.
      vi.mocked(api.comments).mockImplementation(() => fail(502, 'No answer'));
      answer.resolve({
        ok: true,
        data: { thread: pendingThread('PRRT_2'), pendingReview: draft(2) },
      });
      await saving;
      await vi.waitFor(() =>
        expect(review.commentsError?.message).toBe('No answer'),
      );
      expect(shown(review).pendingReview).toEqual(successor);
      expect(shown(review).threads.map((t) => [t.id, t.pending])).toEqual([
        ['PRRT_3', true],
        ['PRRT_2', false],
      ]);
    });

    it.each([
      ['the submitted draft', 'PRR_9', false],
      ['a newer draft', 'PRR_10', true],
    ])(
      'settles a late save to %s it never showed, even if reloads fail',
      async (_, reviewId, pending) => {
        const answer = deferred<Created>();
        const api = fakeApi({
          createComment: vi.fn(() => answer.promise),
          submitReview: vi.fn(() => submitted('PRR_9')),
        });
        const review = new GuidedReviewState(api, HEAD);
        await review.loadComments();
        vi.mocked(api.comments).mockImplementation(() =>
          fail(502, 'No answer'),
        );
        const saving = add(review);
        await review.finish({ event: 'COMMENT' });
        answer.resolve({
          ok: true,
          data: {
            thread: pendingThread('PRRT_2', reviewId),
            pendingReview: draft(1, reviewId),
          },
        });
        await saving;
        await vi.waitFor(() =>
          expect(review.commentsError?.message).toBe('No answer'),
        );
        expect(shown(review).pendingReview).toEqual(
          pending ? draft(1, reviewId) : null,
        );
        const saved = shown(review).threads.find((t) => t.id === 'PRRT_2');
        expect(saved?.pending).toBe(pending);
        expect(saved?.comments.map((c) => c.pending)).toEqual([pending]);
      },
    );

    it('reloads after a late save to a draft it never showed', async () => {
      const answer = deferred<Created>();
      const api = fakeApi({
        createComment: vi.fn(() => answer.promise),
        submitReview: vi.fn(() => submitted()),
      });
      const review = new GuidedReviewState(api, HEAD);
      await review.loadComments();
      const saving = add(review);
      await review.finish({ event: 'APPROVE' });
      await vi.waitFor(() => expect(api.comments).toHaveBeenCalledTimes(2));
      await new Promise((resolve) => setTimeout(resolve));
      answer.resolve({
        ok: true,
        data: { thread: pendingThread('PRRT_2'), pendingReview: draft(1) },
      });
      await saving;
      await vi.waitFor(() => expect(shown(review).pendingReview).toBeNull());
      expect(api.comments).toHaveBeenCalledTimes(3);
    });
  });

  it('publishes only through Finish Review, then reloads the threads', async () => {
    const api = fakeApi({
      submitReview: vi.fn(() =>
        ok({
          id: 1,
          nodeId: null,
          state: 'COMMENTED',
          body: null,
          commitId: HEAD,
          htmlUrl: null,
          submittedAt: null,
          fromPending: true,
        }),
      ),
    });
    const review = new GuidedReviewState(api, HEAD);
    await review.load();
    expect(api.comments).toHaveBeenCalledTimes(1);
    await review.finish({ event: 'COMMENT' });
    expect(api.submitReview).toHaveBeenCalledWith({
      event: 'COMMENT',
      commitId: HEAD,
    });
    await vi.waitFor(() => expect(api.comments).toHaveBeenCalledTimes(2));
  });
});
