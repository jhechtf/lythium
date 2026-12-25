import type {
  DiffFile,
  ReviewCommentsResponse,
  ReviewGroupsResponse,
  ReviewProgressResponse,
  ReviewThread,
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

  it('publishes only through Finish Review, then reloads the threads', async () => {
    const api = fakeApi({
      submitReview: vi.fn(() =>
        ok({
          id: 1,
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
