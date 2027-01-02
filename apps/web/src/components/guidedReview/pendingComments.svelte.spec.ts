import type {
  DiffFile,
  ReviewComment,
  ReviewCommentsResponse,
  ReviewGroupsResponse,
  ReviewThread,
} from '@lythium/api/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import type { ApiResult, GuidedApi } from '#lib/review/guidedApi.ts';
import { GuidedReviewState } from '#lib/review/guidedReview.svelte.ts';
import GuidedReview from './guidedReview.svelte';

const HEAD = 'head1';

const files: DiffFile[] = [
  {
    filename: 'src/api.ts',
    status: 'modified',
    additions: 1,
    deletions: 1,
    changes: 2,
    patch: '@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three',
  },
];

const groupsData = (): ReviewGroupsResponse => ({
  headSha: HEAD,
  totalFiles: 1,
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
      files: [{ path: 'src/api.ts', startLine: null, endLine: null }],
    },
  ],
});

const comment = (over: Partial<ReviewComment>): ReviewComment => ({
  id: 'PRRC_x',
  author: { login: 'me', id: 2, avatarUrl: null },
  body: 'Body',
  bodyHtml: '',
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
  ...over,
});

const threadOn = (
  id: string,
  side: 'LEFT' | 'RIGHT',
  comments: ReviewComment[],
): ReviewThread => ({
  id,
  path: 'src/api.ts',
  side,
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
  pending: comments[0].pending,
  comments,
});

const mine = {
  viewerDidAuthor: true,
  viewerCanUpdate: true,
  viewerCanDelete: true,
};

/** Someone else's published comment with the reviewer's pending reply under it. */
const published = threadOn('PRRT_1', 'RIGHT', [
  comment({
    id: 'PRRC_1',
    author: { login: 'octocat', id: 1, avatarUrl: null },
    body: 'Why uppercase?',
  }),
  comment({
    id: 'PRRC_2',
    body: 'Because **shouting**',
    pending: true,
    reviewId: 'PRR_9',
    replyToId: 'PRRC_1',
    ...mine,
  }),
  // The reviewer's own, but published: it stays as it is.
  comment({ id: 'PRRC_4', body: 'Said earlier', ...mine }),
]);

/** A thread of the reviewer's that is only a pending root. */
const draftThread = threadOn('PRRT_2', 'LEFT', [
  comment({
    id: 'PRRC_3',
    body: 'Was this removed on purpose?',
    pending: true,
    reviewId: 'PRR_9',
    ...mine,
  }),
]);

const commentsData = (): ReviewCommentsResponse => ({
  headSha: HEAD,
  files: [{ path: 'src/api.ts', threads: [published, draftThread] }],
  pendingReview: { id: 'PRR_9', commitId: HEAD, commentCount: 2 },
  truncated: false,
});

const ok = <T>(data: T): Promise<ApiResult<T>> =>
  Promise.resolve({ ok: true, data });
const fail = (status: number, message: string) =>
  Promise.resolve({ ok: false as const, error: { status, message } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function fakeApi(over: Partial<GuidedApi> = {}): GuidedApi {
  return {
    groups: vi.fn(() => ok(groupsData())),
    progress: vi.fn(() =>
      ok({
        headSha: HEAD,
        groups: { total: 1, reviewed: 0, reviewedIds: [] },
        files: { total: 1, viewed: 0, viewedPaths: [] },
      }),
    ),
    comments: vi.fn(() => ok(commentsData())),
    setGroupReviewed: vi.fn(() => ok(undefined)),
    createComment: vi.fn(),
    reply: vi.fn(),
    submitReview: vi.fn(),
    updateComment: vi.fn((id: string, body: string) =>
      ok({
        comment: {
          ...(id === 'PRRC_2'
            ? published.comments[1]
            : draftThread.comments[0]),
          body,
        },
      }),
    ),
    deleteComment: vi.fn(() => ok(undefined)),
    ...over,
  } as GuidedApi;
}

function shown(review: GuidedReviewState) {
  if (review.comments.state !== 'ready') throw new Error('not ready');
  return review.comments.data;
}
const ids = (review: GuidedReviewState) =>
  shown(review).files.flatMap((f) =>
    f.threads.map((t) => [t.id, t.comments.map((c) => c.id)]),
  );

describe('GuidedReviewState edits and deletes', () => {
  it('shows a saved edit, keeping the comment pending', async () => {
    const api = fakeApi();
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    const result = await review.editComment('PRRC_2', 'Edited *reply*');
    expect(result.ok).toBe(true);
    expect(api.updateComment).toHaveBeenCalledWith('PRRC_2', 'Edited *reply*');
    const edited = shown(review).files[0].threads[0].comments[1];
    expect(edited).toMatchObject({ body: 'Edited *reply*', pending: true });
    expect(shown(review).pendingReview?.commentCount).toBe(2);
  });

  it('keeps the comment as it was when an edit fails', async () => {
    const api = fakeApi({ updateComment: vi.fn(() => fail(403, 'Nope')) });
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    const before = shown(review);
    const result = await review.editComment('PRRC_2', 'Edited');
    expect(result.ok).toBe(false);
    expect(shown(review)).toBe(before);
  });

  it('deletes a pending reply under a published comment, counting it off', async () => {
    const review = new GuidedReviewState(fakeApi(), HEAD);
    await review.loadComments();
    await review.deleteComment('PRRC_2');
    expect(ids(review)).toEqual([
      ['PRRT_1', ['PRRC_1', 'PRRC_4']],
      ['PRRT_2', ['PRRC_3']],
    ]);
    expect(shown(review).files[0].threads[0].pending).toBe(false);
    expect(shown(review).pendingReview?.commentCount).toBe(1);
  });

  it('drops an emptied thread and counts the last pending comment off', async () => {
    const review = new GuidedReviewState(fakeApi(), HEAD);
    await review.loadComments();
    await review.deleteComment('PRRC_3');
    await review.deleteComment('PRRC_2');
    expect(ids(review)).toEqual([['PRRT_1', ['PRRC_1', 'PRRC_4']]]);
    // The draft may still exist (the API only tries to drop it): only a read can say.
    expect(shown(review).pendingReview).toEqual({
      id: 'PRR_9',
      commitId: HEAD,
      commentCount: 0,
    });
  });

  it('keeps the comment when a delete fails', async () => {
    const api = fakeApi({ deleteComment: vi.fn(() => fail(502, 'No answer')) });
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    const result = await review.deleteComment('PRRC_3');
    expect(result.ok).toBe(false);
    expect(ids(review)).toContainEqual(['PRRT_2', ['PRRC_3']]);
    expect(shown(review).pendingReview?.commentCount).toBe(2);
  });

  it('does not count a deletion twice when a refresh already left it out', async () => {
    const answer = deferred<ApiResult<void>>();
    const api = fakeApi({ deleteComment: vi.fn(() => answer.promise) });
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    const deleting = review.deleteComment('PRRC_3');
    const after = commentsData();
    after.files[0].threads = [published];
    after.pendingReview = { id: 'PRR_9', commitId: HEAD, commentCount: 1 };
    vi.mocked(api.comments).mockImplementation(() => ok(after));
    await review.loadComments();
    answer.resolve({ ok: true, data: undefined });
    await deleting;
    expect(shown(review).pendingReview?.commentCount).toBe(1);
    expect(ids(review)).toEqual([['PRRT_1', ['PRRC_1', 'PRRC_2', 'PRRC_4']]]);
  });

  it('reads again when a refresh under way may predate the delete', async () => {
    const stale = deferred<ApiResult<ReviewCommentsResponse>>();
    const api = fakeApi();
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    const fresh = commentsData();
    fresh.files[0].threads = [published];
    fresh.pendingReview = { id: 'PRR_9', commitId: HEAD, commentCount: 1 };
    vi.mocked(api.comments)
      .mockImplementationOnce(() => stale.promise)
      .mockImplementation(() => ok(fresh));
    const refresh = review.loadComments();
    await review.deleteComment('PRRC_3');
    // The old read still has the comment; its answer must not bring it back.
    stale.resolve({ ok: true, data: commentsData() });
    await refresh;
    await vi.waitFor(() => expect(api.comments).toHaveBeenCalledTimes(3));
    await vi.waitFor(() =>
      expect(ids(review)).toEqual([['PRRT_1', ['PRRC_1', 'PRRC_2', 'PRRC_4']]]),
    );
    expect(shown(review).pendingReview?.commentCount).toBe(1);
  });

  it('keeps counting comments a truncated read left out after a delete', async () => {
    const api = fakeApi({
      // Three in the draft, two listed.
      comments: vi.fn(() =>
        ok({
          ...commentsData(),
          pendingReview: { id: 'PRR_9', commitId: HEAD, commentCount: 3 },
          truncated: true,
        }),
      ),
    });
    const review = new GuidedReviewState(api, HEAD);
    await review.loadComments();
    await review.deleteComment('PRRC_3');
    expect(shown(review).pendingReview?.commentCount).toBe(2);
    // A reply whose answer saw the draft before the delete still counts once.
    vi.mocked(api.reply).mockImplementation(() =>
      ok({
        threadId: 'PRRT_1',
        comment: comment({ id: 'PRRC_5', pending: true, reviewId: 'PRR_9' }),
        pendingReview: { id: 'PRR_9', commitId: HEAD, commentCount: 3 },
      }),
    );
    await review.reply('PRRT_1', 'More');
    expect(shown(review).pendingReview?.commentCount).toBe(3);
  });

  it('leaves an edit published when Finish Review published it meanwhile', async () => {
    const answer = deferred<ApiResult<{ comment: ReviewComment }>>();
    const api = fakeApi({
      updateComment: vi.fn(() => answer.promise),
      submitReview: vi.fn(() =>
        ok({
          id: 1,
          nodeId: 'PRR_9',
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
    const editing = review.editComment('PRRC_3', 'Edited');
    await review.finish({ event: 'COMMENT' });
    answer.resolve({
      ok: true,
      data: { comment: { ...draftThread.comments[0], body: 'Edited' } },
    });
    await editing;
    await vi.waitFor(() =>
      expect(review.commentsError?.message).toBe('No answer'),
    );
    const edited = shown(review).files[0].threads[1].comments[0];
    expect(edited).toMatchObject({ body: 'Edited', pending: false });
  });
});

beforeEach(() => page.viewport(1280, 900));

const views = [
  ['guided review', async () => {}],
  [
    'all files',
    async () => {
      await page.getByRole('button', { name: 'Show all files' }).click();
      // Threads there are mounted into Shiki's markup, not rendered by Svelte.
      await expect
        .poll(() => document.querySelectorAll('.shiki-hunk .thread').length, {
          timeout: 10_000,
        })
        .toBe(2);
    },
  ],
] as const;

async function setup(api: GuidedApi, view: (typeof views)[number][1]) {
  const review = new GuidedReviewState(api, HEAD);
  await review.load();
  await render(GuidedReview, { files, review });
  await view();
  // Shiki mounts its threads a little later in the all-files view.
  await expect
    .element(page.getByText('Why uppercase?'), { timeout: 10_000 })
    .toBeVisible();
  return review;
}

const editButtons = () =>
  page.getByRole('button', { name: 'Edit pending comment' });
const deleteButtons = () =>
  page.getByRole('button', { name: 'Delete pending comment' });
const replyRow = () =>
  page.getByRole('article').filter({ hasText: 'Because **shouting**' });

describe.each(views)('pending comment controls in %s', (_, view) => {
  it('offers them only on the reviewer’s own pending comments', async () => {
    await setup(fakeApi(), view);
    expect(editButtons().all()).toHaveLength(2);
    expect(deleteButtons().all()).toHaveLength(2);
    for (const text of ['Why uppercase?', 'Said earlier']) {
      const row = page.getByRole('article').filter({ hasText: text });
      await expect
        .element(row.getByRole('button', { name: /pending comment/ }))
        .not.toBeInTheDocument();
    }
  });

  it('hides them when writes are off', async () => {
    const api = fakeApi({
      comments: vi.fn(() => ok({ ...commentsData(), headSha: 'newer' })),
    });
    await setup(api, view);
    await expect.element(editButtons().first()).not.toBeInTheDocument();
    await expect.element(deleteButtons().first()).not.toBeInTheDocument();
  });

  it('edits the raw Markdown and shows the saved text', async () => {
    const api = fakeApi();
    await setup(api, view);
    await replyRow()
      .getByRole('button', { name: 'Edit pending comment' })
      .click();
    const field = page.getByRole('textbox', { name: 'Edit pending comment' });
    await expect.element(field).toHaveFocus();
    await expect.element(field).toHaveValue('Because **shouting**');
    await field.fill('Because _quiet_');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.element(page.getByText('Because _quiet_')).toBeVisible();
    await expect.element(field).not.toBeInTheDocument();
    expect(api.updateComment).toHaveBeenCalledWith('PRRC_2', 'Because _quiet_');
    await expect
      .element(
        page
          .getByRole('article')
          .filter({ hasText: 'Because _quiet_' })
          .getByRole('button', { name: 'Edit pending comment' }),
      )
      .toHaveFocus();
  });

  it('cancels an edit with the button or Escape, keeping the comment', async () => {
    const api = fakeApi();
    await setup(api, view);
    const edit = replyRow().getByRole('button', {
      name: 'Edit pending comment',
    });
    const field = page.getByRole('textbox', { name: 'Edit pending comment' });
    await edit.click();
    await field.fill('Thrown away');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect.element(field).not.toBeInTheDocument();
    await expect.element(page.getByText('Because **shouting**')).toBeVisible();
    await expect.element(edit).toHaveFocus();

    await userEvent.keyboard('{Enter}');
    await expect.element(field).toHaveFocus();
    await userEvent.keyboard('x{Escape}');
    await expect.element(field).not.toBeInTheDocument();
    await expect.element(edit).toHaveFocus();
    expect(api.updateComment).not.toHaveBeenCalled();
  });

  it('keeps the edited text and says why when saving fails', async () => {
    const api = fakeApi({
      updateComment: vi.fn(() => fail(502, 'Could not save the comment')),
    });
    await setup(api, view);
    await replyRow()
      .getByRole('button', { name: 'Edit pending comment' })
      .click();
    const field = page.getByRole('textbox', { name: 'Edit pending comment' });
    await field.fill('Still mine');
    await userEvent.click(
      page.getByRole('button', { name: 'Save', exact: true }),
    );
    await expect
      .element(page.getByRole('alert').filter({ hasText: 'Could not save' }))
      .toBeVisible();
    await expect.element(field).toHaveValue('Still mine');
    await expect.element(field).toHaveFocus();
  });

  it('asks first, then deletes a reply and keeps its thread', async () => {
    const api = fakeApi();
    const review = await setup(api, view);
    const remove = replyRow().getByRole('button', {
      name: 'Delete pending comment',
    });
    await remove.click();
    const keep = page.getByRole('button', { name: 'Cancel', exact: true });
    await expect.element(keep).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect.element(remove).toHaveFocus();
    expect(api.deleteComment).not.toHaveBeenCalled();

    await remove.click();
    await page.getByRole('button', { name: 'Delete comment' }).click();
    await expect
      .element(page.getByText('Because **shouting**'))
      .not.toBeInTheDocument();
    expect(api.deleteComment).toHaveBeenCalledWith('PRRC_2');
    await expect.element(page.getByText('Why uppercase?')).toBeVisible();
    expect(shown(review).pendingReview?.commentCount).toBe(1);
    // Focus stays on the thread that's left.
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Review thread on line 2',
    );
  });

  it('removes a thread once its last comment is deleted', async () => {
    const review = await setup(fakeApi(), view);
    await page
      .getByRole('article')
      .filter({ hasText: 'Was this removed on purpose?' })
      .getByRole('button', { name: 'Delete pending comment' })
      .click();
    await page.getByRole('button', { name: 'Delete comment' }).click();
    await expect
      .element(page.getByText('Was this removed on purpose?'))
      .not.toBeInTheDocument();
    await expect
      .element(
        page.getByRole('region', { name: 'Review thread on line 2 (old)' }),
      )
      .not.toBeInTheDocument();
    expect(shown(review).pendingReview?.commentCount).toBe(1);
    // Focus moves to the diff around it rather than getting lost.
    expect(document.activeElement).not.toBe(document.body);
  });

  it('keeps the comment and says why when deleting fails', async () => {
    const api = fakeApi({
      deleteComment: vi.fn(() => fail(502, 'Could not delete the comment')),
    });
    await setup(api, view);
    const remove = replyRow().getByRole('button', {
      name: 'Delete pending comment',
    });
    await remove.click();
    await page.getByRole('button', { name: 'Delete comment' }).click();
    await expect
      .element(page.getByRole('alert').filter({ hasText: 'Could not delete' }))
      .toBeVisible();
    await expect.element(page.getByText('Because **shouting**')).toBeVisible();
    await expect.element(remove).toHaveFocus();
  });
});
