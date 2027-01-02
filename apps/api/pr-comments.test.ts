import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app.ts';
import {
  MAX_COMMENT_PAGES,
  parseCommentBody,
  parseCreateComment,
} from './pr-comments.ts';
import { MAX_REVIEW_BODY } from './pr-review.ts';
import { clearViewerCache } from './review-context.ts';
import { AUTHOR, as, PR_URL, REVIEWER, SHA } from './review-test-utils.ts';
import type {
  CreateReviewCommentResponse,
  ReplyReviewCommentResponse,
  ReviewCommentsResponse,
  SubmitReviewResponse,
  UpdateReviewCommentResponse,
} from './types.ts';

const OTHER = 3;
const OLD_SHA = 'd'.repeat(40);
const USERS: Record<string, number> = {
  author: AUTHOR,
  reviewer: REVIEWER,
  other: OTHER,
};

interface FakeReview {
  id: string;
  pr: string;
  user: string;
  state: string;
  commit: string;
  body: string;
}

interface FakeThread {
  id: string;
  pr: string;
  path: string;
  line: number | null;
  side: 'LEFT' | 'RIGHT';
  startLine: number | null;
  startSide: 'LEFT' | 'RIGHT' | null;
  originalLine: number;
}

interface FakeComment {
  id: string;
  thread: string;
  review: string;
  user: string;
  body: string;
  createdAt: string;
  replyTo: string | null;
}

type Failure =
  | { status: number; headers?: HeadersInit }
  | { errors: { type?: string; message: string }[] };

/**
 * A fake GitHub holding PRs, reviews, threads and comments, answering the
 * GraphQL operations the comments routes send (by operation name) and the
 * REST calls Finish Review makes. Pending reviews and their comments are
 * visible only to their author, as on GitHub.
 */
function fakeCommentsGithub(
  opts: {
    reviews?: FakeReview[];
    threads?: FakeThread[];
    comments?: FakeComment[];
    /** Fail a GraphQL operation (by name) or REST path. */
    failures?: Record<string, Failure>;
    /** Paths GitHub accepts comments on. */
    files?: string[];
  } = {},
) {
  const prs: Record<string, { id: string; head: string }> = {
    'o/r#7': { id: 'PR_7', head: SHA },
    'o/r#9': { id: 'PR_9', head: SHA },
  };
  const reviews = [...(opts.reviews ?? [])];
  const threads = [...(opts.threads ?? [])];
  const comments = [...(opts.comments ?? [])];
  const files = opts.files ?? ['src/a.ts', 'src/b.ts'];
  const ops: { op: string; variables: Record<string, unknown> }[] = [];
  let seq = 100;
  const nextId = (prefix: string) => `${prefix}_${++seq}`;

  const reviewOf = (id: string) => reviews.find((r) => r.id === id);
  const visible = (c: FakeComment, viewer: string) => {
    const r = reviewOf(c.review);
    return r?.state !== 'PENDING' || r.user === viewer;
  };
  const threadComments = (t: FakeThread, viewer: string) =>
    comments.filter((c) => c.thread === t.id && visible(c, viewer));
  const threadVisible = (t: FakeThread, viewer: string) =>
    threadComments(t, viewer).length > 0;

  const commentNode = (c: FakeComment, viewer: string) => ({
    id: c.id,
    body: c.body,
    bodyHTML: `<p>${c.body}</p>`,
    createdAt: c.createdAt,
    updatedAt: c.createdAt,
    lastEditedAt: null,
    state: reviewOf(c.review)?.state === 'PENDING' ? 'PENDING' : 'SUBMITTED',
    url: `https://github.com/o/r/pull/7#discussion_${c.id}`,
    viewerDidAuthor: c.user === viewer,
    viewerCanUpdate: c.user === viewer,
    viewerCanDelete: c.user === viewer,
    author: {
      login: c.user,
      avatarUrl: `https://avatars/${c.user}`,
      databaseId: USERS[c.user],
    },
    replyTo: c.replyTo ? { id: c.replyTo } : null,
    pullRequestReview: { id: c.review },
  });
  const page = <T>(items: T[], after: unknown, size: number) => {
    const start = typeof after === 'string' ? Number(after) : 0;
    return {
      pageInfo: {
        hasNextPage: start + size < items.length,
        endCursor: String(start + size),
      },
      nodes: items.slice(start, start + size),
    };
  };
  const threadNode = (t: FakeThread, viewer: string, withComments = true) => ({
    id: t.id,
    path: t.path,
    line: t.line,
    startLine: t.startLine,
    originalLine: t.originalLine,
    originalStartLine: t.startLine,
    diffSide: t.side,
    startDiffSide: t.startSide,
    subjectType: 'LINE',
    isOutdated: t.line === null,
    isResolved: false,
    viewerCanReply: true,
    root: {
      nodes: threadComments(t, viewer)
        .slice(0, 1)
        .map(() => ({ diffHunk: '@@ -1,3 +1,3 @@' })),
    },
    ...(withComments && {
      comments: page(
        threadComments(t, viewer).map((c) => commentNode(c, viewer)),
        null,
        100,
      ),
    }),
  });
  const pendingNodes = (prId: string, viewer: string) =>
    reviews
      .filter(
        (r) => r.pr === prId && r.state === 'PENDING' && r.user === viewer,
      )
      .map((r) => ({
        id: r.id,
        viewerDidAuthor: true,
        commit: { oid: r.commit },
        comments: {
          totalCount: comments.filter((c) => c.review === r.id).length,
        },
      }));
  const prNode = (prId: string, head: string, viewer: string) => ({
    id: prId,
    headRefOid: head,
    reviews: { nodes: pendingNodes(prId, viewer) },
  });
  const notFound = (path: string) => ({
    type: 'NOT_FOUND',
    path: [path],
    message: `Could not resolve to a ${path}`,
  });

  function graphql(
    op: string,
    v: Record<string, unknown>,
    viewer: string,
  ): unknown {
    const pr = prs[`${v.owner}/${v.name}#${v.number}`];
    const refused = (message: string) => ({
      data: {
        [Object.keys(MUTATION_FIELDS).includes(op) ? MUTATION_FIELDS[op] : 'x']:
          null,
      },
      errors: [{ type: 'UNPROCESSABLE', message }],
    });
    switch (op) {
      case 'ReviewThreads': {
        if (!pr)
          return {
            data: { repository: null },
            errors: [notFound('repository')],
          };
        const visibleThreads = threads.filter(
          (t) => t.pr === pr.id && threadVisible(t, viewer),
        );
        const p = page(visibleThreads, v.after, 100);
        return {
          data: {
            repository: {
              pullRequest: {
                ...prNode(pr.id, pr.head, viewer),
                reviewThreads: {
                  pageInfo: p.pageInfo,
                  nodes: p.nodes.map((t) => threadNode(t, viewer)),
                },
              },
            },
          },
        };
      }
      case 'ThreadComments': {
        const t = threads.find((x) => x.id === v.id);
        if (!t) return { data: { node: null }, errors: [notFound('node')] };
        return {
          data: {
            node: {
              comments: page(
                threadComments(t, viewer).map((c) => commentNode(c, viewer)),
                v.after,
                100,
              ),
            },
          },
        };
      }
      case 'ReviewTarget': {
        if (!pr)
          return {
            data: { repository: null },
            errors: [notFound('repository')],
          };
        const data: Record<string, unknown> = {
          repository: { pullRequest: prNode(pr.id, pr.head, viewer) },
        };
        if (v.withNode) {
          const t = threads.find(
            (x) => x.id === v.node && threadVisible(x, viewer),
          );
          const c = comments.find((x) => x.id === v.node && visible(x, viewer));
          const th = c && threads.find((x) => x.id === c.thread);
          data.node = t
            ? { id: t.id, pullRequest: { id: t.pr } }
            : c && th
              ? {
                  id: c.id,
                  viewerDidAuthor: c.user === viewer,
                  pullRequest: { id: th.pr },
                }
              : null;
          if (!data.node) return { data, errors: [notFound('node')] };
        }
        return { data };
      }
      case 'StartReview': {
        if (pendingNodes(String(v.pr), viewer).length > 0) {
          return refused(
            'User can only have one pending review per pull request',
          );
        }
        const r: FakeReview = {
          id: nextId('PRR'),
          pr: String(v.pr),
          user: viewer,
          state: 'PENDING',
          commit: String(v.commit),
          body: '',
        };
        reviews.push(r);
        return {
          data: {
            addPullRequestReview: {
              pullRequestReview: {
                id: r.id,
                state: r.state,
                commit: { oid: r.commit },
              },
            },
          },
        };
      }
      case 'AddThread': {
        const input = v.input as Record<string, unknown>;
        const r = reviewOf(String(input.pullRequestReviewId));
        if (!r || r.user !== viewer || r.state !== 'PENDING') {
          return {
            data: { addPullRequestReviewThread: null },
            errors: [notFound('pullRequestReviewId')],
          };
        }
        if (!files.includes(String(input.path))) {
          return refused('Path could not be resolved');
        }
        const t: FakeThread = {
          id: nextId('PRRT'),
          pr: r.pr,
          path: String(input.path),
          line: Number(input.line),
          side: (input.side as 'LEFT' | 'RIGHT') ?? 'RIGHT',
          startLine: (input.startLine as number) ?? null,
          startSide: (input.startSide as 'LEFT' | 'RIGHT') ?? null,
          originalLine: Number(input.line),
        };
        threads.push(t);
        comments.push({
          id: nextId('PRRC'),
          thread: t.id,
          review: r.id,
          user: viewer,
          body: String(input.body),
          createdAt: '2026-12-14T00:00:00Z',
          replyTo: null,
        });
        const node = threadNode(t, viewer, false);
        return {
          data: {
            addPullRequestReviewThread: {
              thread: {
                ...node,
                comments: {
                  nodes: threadComments(t, viewer)
                    .slice(0, 1)
                    .map((c) => commentNode(c, viewer)),
                },
              },
            },
          },
        };
      }
      case 'AddReply': {
        const input = v.input as Record<string, unknown>;
        const r = reviewOf(String(input.pullRequestReviewId));
        const t = threads.find((x) => x.id === input.pullRequestReviewThreadId);
        if (!r || r.user !== viewer || !t || !threadVisible(t, viewer)) {
          return {
            data: { addPullRequestReviewThreadReply: null },
            errors: [notFound('thread')],
          };
        }
        const root = threadComments(t, viewer)[0];
        const c: FakeComment = {
          id: nextId('PRRC'),
          thread: t.id,
          review: r.id,
          user: viewer,
          body: String(input.body),
          createdAt: '2026-12-14T01:00:00Z',
          replyTo: root.id,
        };
        comments.push(c);
        return {
          data: {
            addPullRequestReviewThreadReply: {
              comment: commentNode(c, viewer),
            },
          },
        };
      }
      case 'UpdateComment': {
        const c = comments.find((x) => x.id === v.id && visible(x, viewer));
        if (!c)
          return {
            data: { updatePullRequestReviewComment: null },
            errors: [notFound('comment')],
          };
        c.body = String(v.body);
        return {
          data: {
            updatePullRequestReviewComment: {
              pullRequestReviewComment: commentNode(c, viewer),
            },
          },
        };
      }
      case 'DeleteComment': {
        const i = comments.findIndex(
          (x) => x.id === v.id && visible(x, viewer),
        );
        if (i < 0)
          return {
            data: { deletePullRequestReviewComment: null },
            errors: [notFound('comment')],
          };
        const [c] = comments.splice(i, 1);
        const r = reviewOf(c.review);
        return {
          data: {
            deletePullRequestReviewComment: {
              pullRequestReview: r && {
                id: r.id,
                state: r.state,
                body: r.body,
                comments: {
                  totalCount: comments.filter((x) => x.review === r.id).length,
                },
              },
            },
          },
        };
      }
      case 'DeleteReview': {
        const i = reviews.findIndex(
          (r) => r.id === v.id && r.user === viewer && r.state === 'PENDING',
        );
        if (i < 0)
          return {
            data: { deletePullRequestReview: null },
            errors: [notFound('review')],
          };
        reviews.splice(i, 1);
        return {
          data: {
            deletePullRequestReview: { pullRequestReview: { id: v.id } },
          },
        };
      }
    }
    throw new Error(`unexpected operation ${op}`);
  }

  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const token = (
      (init?.headers as Record<string, string>)?.Authorization ?? ''
    ).replace('Bearer ', '');
    const json = (v: unknown, status = 200) =>
      new Response(JSON.stringify(v), { status });
    if (USERS[token] === undefined) return new Response('bad', { status: 401 });
    const fail = (key: string) => {
      const f = opts.failures?.[key];
      if (!f) return null;
      if ('errors' in f) return json({ data: {}, errors: f.errors });
      return new Response('fail', { status: f.status, headers: f.headers });
    };

    if (url.pathname === '/graphql') {
      const { query, variables } = JSON.parse(String(init?.body));
      const op = /(?:query|mutation) (\w+)/.exec(query)?.[1] ?? '';
      ops.push({ op, variables });
      return fail(op) ?? json(graphql(op, variables, token));
    }

    const failed = fail(url.pathname);
    if (failed) return failed;
    // REST, for Finish Review (LYT-57).
    if (url.pathname === '/user') {
      return json({ id: USERS[token], login: token });
    }
    if (url.pathname === '/repos/o/r/pulls/7') {
      return json({
        head: { sha: SHA },
        user: { id: AUTHOR },
        base: { sha: 'c'.repeat(40), repo: { permissions: { push: false } } },
      });
    }
    if (url.pathname === '/repos/o/r/pulls/7/reviews' && !init?.method) {
      return json(
        reviews
          .filter((r) => r.pr === 'PR_7')
          .filter((r) => r.state !== 'PENDING' || r.user === token)
          .map((r, i) => ({
            id: i + 1,
            node_id: r.id,
            state: r.state,
            commit_id: r.commit,
            user: { id: USERS[r.user] },
          })),
      );
    }
    const events = url.pathname.match(
      /^\/repos\/o\/r\/pulls\/7\/reviews\/(\d+)\/events$/,
    );
    if (events && init?.method === 'POST') {
      const mine = reviews.filter(
        (r) => r.pr === 'PR_7' && (r.state !== 'PENDING' || r.user === token),
      );
      const r = mine[Number(events[1]) - 1];
      r.state = 'COMMENTED';
      return json({
        id: Number(events[1]),
        state: r.state,
        commit_id: r.commit,
      });
    }
    return new Response('not stubbed', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    fetchMock,
    ops,
    reviews,
    threads,
    comments,
    opNames: () => ops.map((o) => o.op),
  };
}

const MUTATION_FIELDS: Record<string, string> = {
  StartReview: 'addPullRequestReview',
  AddThread: 'addPullRequestReviewThread',
  AddReply: 'addPullRequestReviewThreadReply',
  UpdateComment: 'updatePullRequestReviewComment',
  DeleteComment: 'deletePullRequestReviewComment',
  DeleteReview: 'deletePullRequestReview',
};

/** A published thread by the author on src/a.ts:10, with one reply. */
const published = () => ({
  reviews: [
    {
      id: 'PRR_1',
      pr: 'PR_7',
      user: 'author',
      state: 'COMMENTED',
      commit: SHA,
      body: '',
    },
  ],
  threads: [
    {
      id: 'PRRT_1',
      pr: 'PR_7',
      path: 'src/a.ts',
      line: 10,
      side: 'RIGHT' as const,
      startLine: null,
      startSide: null,
      originalLine: 10,
    },
  ],
  comments: [
    {
      id: 'PRRC_1',
      thread: 'PRRT_1',
      review: 'PRR_1',
      user: 'author',
      body: 'Why **this**?',
      createdAt: '2026-12-01T00:00:00Z',
      replyTo: null,
    },
  ],
});

const list = async (token = 'reviewer', url = PR_URL) => {
  const res = await app.request(`${url}/review-comments`, as(token));
  return { res, out: (await res.json()) as ReviewCommentsResponse };
};
const create = (body: unknown, token = 'reviewer') =>
  app.request(`${PR_URL}/review-comments`, as(token, 'POST', body));
const reply = (thread: string, body: unknown, token = 'reviewer') =>
  app.request(
    `${PR_URL}/review-threads/${thread}/replies`,
    as(token, 'POST', body),
  );
const update = (id: string, body: unknown, token = 'reviewer') =>
  app.request(`${PR_URL}/review-comments/${id}`, as(token, 'PATCH', body));
const remove = (id: string, token = 'reviewer') =>
  app.request(`${PR_URL}/review-comments/${id}`, as(token, 'DELETE'));

const MUTATIONS = Object.keys(MUTATION_FIELDS);
const mutationsIn = (ops: string[]) => ops.filter((o) => MUTATIONS.includes(o));

afterEach(() => {
  clearViewerCache();
  vi.unstubAllGlobals();
});

describe('GET …/review-comments', () => {
  it('groups threads by file, then line, with author, time, body and position', async () => {
    const base = published();
    const thread = (
      id: string,
      path: string,
      line: number | null,
      extra: Partial<FakeThread> = {},
    ): FakeThread => ({
      id,
      pr: 'PR_7',
      path,
      line,
      side: 'RIGHT',
      startLine: null,
      startSide: null,
      originalLine: line ?? 3,
      ...extra,
    });
    const comment = (
      id: string,
      threadId: string,
      replyTo: string | null = null,
    ) => ({
      id,
      thread: threadId,
      review: 'PRR_1',
      user: 'author',
      body: `body ${id}`,
      createdAt: '2026-12-02T00:00:00Z',
      replyTo,
    });
    fakeCommentsGithub({
      reviews: base.reviews,
      threads: [
        ...base.threads,
        thread('PRRT_2', 'src/b.ts', 4),
        thread('PRRT_3', 'src/a.ts', 2, { startLine: 1, startSide: 'LEFT' }),
        thread('PRRT_4', 'src/a.ts', 2, { side: 'LEFT' }),
        thread('PRRT_5', 'src/a.ts', null, { originalLine: 5 }),
        thread('PRRT_6', 'src/a.ts', 2),
      ],
      comments: [
        ...base.comments,
        comment('PRRC_2', 'PRRT_2'),
        comment('PRRC_3', 'PRRT_3'),
        comment('PRRC_4', 'PRRT_4'),
        comment('PRRC_5', 'PRRT_5'),
        comment('PRRC_7', 'PRRT_6'),
        comment('PRRC_6', 'PRRT_1', 'PRRC_1'),
      ],
    });
    const { res, out } = await list();
    expect(res.status).toBe(200);
    expect(out.headSha).toBe(SHA);
    expect(out.truncated).toBe(false);
    expect(out.pendingReview).toBeNull();
    expect(out.files.map((f) => f.path)).toEqual(['src/a.ts', 'src/b.ts']);
    const a = out.files[0].threads;
    // On line 2 the range (from line 1) comes first, then LEFT before RIGHT;
    // the outdated thread sorts by its original line.
    expect(a.map((t) => t.id)).toEqual([
      'PRRT_3',
      'PRRT_4',
      'PRRT_6',
      'PRRT_5',
      'PRRT_1',
    ]);
    expect(a[0]).toMatchObject({
      side: 'RIGHT',
      line: 2,
      startLine: 1,
      startSide: 'LEFT',
    });
    expect(a[3]).toMatchObject({
      line: null,
      originalLine: 5,
      isOutdated: true,
    });
    expect(a[4]).toMatchObject({
      path: 'src/a.ts',
      line: 10,
      side: 'RIGHT',
      startLine: null,
      startSide: null,
      diffHunk: '@@ -1,3 +1,3 @@',
      pending: false,
    });
    expect(a[4].comments).toEqual([
      {
        id: 'PRRC_1',
        author: {
          login: 'author',
          id: AUTHOR,
          avatarUrl: 'https://avatars/author',
        },
        body: 'Why **this**?',
        bodyHtml: '<p>Why **this**?</p>',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        lastEditedAt: null,
        pending: false,
        reviewId: 'PRR_1',
        replyToId: null,
        htmlUrl: 'https://github.com/o/r/pull/7#discussion_PRRC_1',
        viewerDidAuthor: false,
        viewerCanUpdate: false,
        viewerCanDelete: false,
      },
      expect.objectContaining({ id: 'PRRC_6', replyToId: 'PRRC_1' }),
    ]);
  });

  it('pages through every thread and every reply', async () => {
    const threads: FakeThread[] = Array.from({ length: 150 }, (_, i) => ({
      id: `PRRT_${i}`,
      pr: 'PR_7',
      path: 'src/a.ts',
      line: i + 1,
      side: 'RIGHT',
      startLine: null,
      startSide: null,
      originalLine: i + 1,
    }));
    const comments: FakeComment[] = threads.map((t, i) => ({
      id: `PRRC_${i}`,
      thread: t.id,
      review: 'PRR_1',
      user: 'author',
      body: 'x',
      createdAt: '2026-12-01T00:00:00Z',
      replyTo: null,
    }));
    for (let i = 0; i < 230; i++) {
      comments.push({ ...comments[0], id: `PRRC_r${i}`, replyTo: 'PRRC_0' });
    }
    const { opNames } = fakeCommentsGithub({
      reviews: published().reviews,
      threads,
      comments,
    });
    const { out } = await list();
    expect(out.truncated).toBe(false);
    expect(out.files[0].threads).toHaveLength(150);
    expect(out.files[0].threads[0].comments).toHaveLength(231);
    expect(opNames()).toEqual([
      'ReviewThreads',
      'ThreadComments',
      'ThreadComments',
      'ReviewThreads',
    ]);
  });

  it('reads the extra reply pages of long threads in parallel', async () => {
    const base = published();
    const threads: FakeThread[] = ['PRRT_A', 'PRRT_B'].map((id, i) => ({
      ...base.threads[0],
      id,
      line: i + 1,
    }));
    const comments: FakeComment[] = threads.flatMap((t) =>
      Array.from({ length: 250 }, (_, i) => ({
        ...base.comments[0],
        id: `${t.id}_c${i}`,
        thread: t.id,
        replyTo: i === 0 ? null : `${t.id}_c0`,
      })),
    );
    const { ops } = fakeCommentsGithub({
      reviews: base.reviews,
      threads,
      comments,
    });
    const { out } = await list();
    expect(out.truncated).toBe(false);
    expect(out.files[0].threads.map((t) => t.comments.length)).toEqual([
      250, 250,
    ]);
    const reads = ops
      .filter((o) => o.op === 'ThreadComments')
      .map((o) => o.variables.id);
    expect(reads).toHaveLength(4);
    // Both threads' second pages are requested before either third page.
    expect(new Set(reads.slice(0, 2))).toEqual(new Set(['PRRT_A', 'PRRT_B']));
  });

  it('marks the list truncated when a thread has more replies than it reads', async () => {
    const base = published();
    const replies = Array.from(
      { length: (MAX_COMMENT_PAGES + 1) * 100 + 5 },
      (_, i) => ({
        ...base.comments[0],
        id: `PRRC_r${i}`,
        replyTo: 'PRRC_1',
      }),
    );
    fakeCommentsGithub({ ...base, comments: [...base.comments, ...replies] });
    const { out } = await list();
    expect(out.truncated).toBe(true);
    expect(out.files[0].threads[0].comments).toHaveLength(
      (MAX_COMMENT_PAGES + 1) * 100,
    );
  });

  it('shows pending comments to their author only', async () => {
    const base = published();
    fakeCommentsGithub({
      reviews: [
        ...base.reviews,
        {
          id: 'PRR_2',
          pr: 'PR_7',
          user: 'reviewer',
          state: 'PENDING',
          commit: SHA,
          body: '',
        },
      ],
      threads: base.threads,
      comments: [
        ...base.comments,
        {
          ...base.comments[0],
          id: 'PRRC_9',
          review: 'PRR_2',
          user: 'reviewer',
          replyTo: 'PRRC_1',
        },
      ],
    });
    const mine = await list('reviewer');
    expect(mine.out.pendingReview).toEqual({
      id: 'PRR_2',
      commitId: SHA,
      commentCount: 1,
    });
    expect(mine.out.files[0].threads[0].comments[1]).toMatchObject({
      id: 'PRRC_9',
      pending: true,
      viewerDidAuthor: true,
    });
    const theirs = await list('author');
    expect(theirs.out.pendingReview).toBeNull();
    expect(theirs.out.files[0].threads[0].comments.map((c) => c.id)).toEqual([
      'PRRC_1',
    ]);
  });

  it.each([
    ['an unknown PR', {}, '/repos/github/o/r/pr/8', 404],
    ['a GitHub 401', { ReviewThreads: { status: 401 } }, PR_URL, 401],
    [
      'a missing permission',
      { ReviewThreads: { errors: [{ type: 'FORBIDDEN', message: 'no' }] } },
      PR_URL,
      403,
    ],
    [
      'a rate limit',
      { ReviewThreads: { status: 403, headers: { 'Retry-After': '9' } } },
      PR_URL,
      429,
    ],
    ['a GitHub error', { ReviewThreads: { status: 500 } }, PR_URL, 502],
  ])('answers %s with the mapped status', async (_, failures, url, status) => {
    fakeCommentsGithub({ failures: failures as Record<string, Failure> });
    const res = await app.request(`${url}/review-comments`, as('reviewer'));
    expect(res.status).toBe(status);
    if (status === 429) expect(res.headers.get('Retry-After')).toBe('9');
  });

  it('rejects a missing token and an unsupported source before calling GitHub', async () => {
    const { fetchMock } = fakeCommentsGithub();
    expect((await app.request(`${PR_URL}/review-comments`)).status).toBe(401);
    const res = await app.request(
      '/repos/gitlab/o/r/pr/7/review-comments',
      as('reviewer'),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('POST …/review-comments', () => {
  it('starts a pending review on the head and holds the comment in it', async () => {
    const gh = fakeCommentsGithub();
    const res = await create({ path: 'src/a.ts', line: 12, body: 'Nit' });
    expect(res.status).toBe(201);
    const out = (await res.json()) as CreateReviewCommentResponse;
    expect(out.thread).toMatchObject({
      path: 'src/a.ts',
      line: 12,
      side: 'RIGHT',
      startLine: null,
      diffHunk: '@@ -1,3 +1,3 @@',
      pending: true,
    });
    expect(out.thread.comments).toEqual([
      expect.objectContaining({
        body: 'Nit',
        pending: true,
        viewerDidAuthor: true,
      }),
    ]);
    expect(out.pendingReview).toMatchObject({ commitId: SHA, commentCount: 1 });
    expect(gh.opNames()).toEqual(['ReviewTarget', 'StartReview', 'AddThread']);
    expect(gh.ops[1].variables).toEqual({ pr: 'PR_7', commit: SHA });
    expect(gh.ops[2].variables.input).toEqual({
      pullRequestReviewId: out.pendingReview.id,
      path: 'src/a.ts',
      line: 12,
      side: 'RIGHT',
      body: 'Nit',
    });
    // Nothing is published: the PR author can't see it.
    expect((await list('author')).out.files).toEqual([]);
  });

  it('adds later comments to the same pending review', async () => {
    const gh = fakeCommentsGithub();
    const first = (await (
      await create({ path: 'src/a.ts', line: 1, body: 'a' })
    ).json()) as CreateReviewCommentResponse;
    const res = await create({
      path: 'src/b.ts',
      line: 2,
      side: 'LEFT',
      body: 'b',
    });
    const second = (await res.json()) as CreateReviewCommentResponse;
    expect(second.pendingReview).toEqual({
      ...first.pendingReview,
      commentCount: 2,
    });
    expect(second.thread.side).toBe('LEFT');
    expect(gh.opNames().filter((o) => o === 'StartReview')).toHaveLength(1);
    expect(gh.reviews).toHaveLength(1);
  });

  it.each([
    [
      'on one side',
      { startLine: 3, line: 5, side: 'RIGHT' },
      { startLine: 3, startSide: 'RIGHT' },
    ],
    [
      'from the base to the head',
      { startLine: 3, startSide: 'LEFT', line: 5 },
      { startLine: 3, startSide: 'LEFT' },
    ],
    [
      'on the base side',
      { startLine: 1, line: 2, side: 'LEFT' },
      { startLine: 1, startSide: 'LEFT' },
    ],
  ])('comments on a line range %s', async (_, range, expected) => {
    const gh = fakeCommentsGithub();
    const res = await create({ path: 'src/a.ts', body: 'r', ...range });
    expect(res.status).toBe(201);
    expect(gh.ops[2].variables.input).toMatchObject(expected);
    const out = (await res.json()) as CreateReviewCommentResponse;
    expect(out.thread).toMatchObject({ ...expected, line: range.line });
  });

  it('sends a one-line range as a single-line comment', async () => {
    const gh = fakeCommentsGithub();
    await create({ path: 'src/a.ts', startLine: 4, line: 4, body: 'x' });
    expect(gh.ops[2].variables.input).not.toHaveProperty('startLine');
  });

  it('answers 409 when the PR moved past the reviewed commit', async () => {
    const gh = fakeCommentsGithub();
    const res = await create({
      path: 'src/a.ts',
      line: 1,
      body: 'x',
      commitId: OLD_SHA,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: 'stale_head',
      headSha: SHA,
    });
    expect(mutationsIn(gh.opNames())).toEqual([]);
  });

  it('answers 409 when the pending review is on an older commit', async () => {
    const gh = fakeCommentsGithub({
      reviews: [
        {
          id: 'PRR_2',
          pr: 'PR_7',
          user: 'reviewer',
          state: 'PENDING',
          commit: OLD_SHA,
          body: '',
        },
      ],
    });
    const res = await create({ path: 'src/a.ts', line: 1, body: 'x' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: 'stale_head',
      headSha: SHA,
      pendingCommitId: OLD_SHA,
    });
    expect(mutationsIn(gh.opNames())).toEqual([]);
  });

  it("passes GitHub's refusal through and removes the review it just started", async () => {
    const gh = fakeCommentsGithub();
    const res = await create({ path: 'nope.ts', line: 1, body: 'x' });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      code: 'rejected',
      error: 'Path could not be resolved',
    });
    expect(gh.opNames()).toEqual([
      'ReviewTarget',
      'StartReview',
      'AddThread',
      'DeleteReview',
    ]);
    expect(gh.reviews).toEqual([]);
  });

  it('keeps an existing pending review when a comment is refused', async () => {
    const gh = fakeCommentsGithub({
      reviews: [
        {
          id: 'PRR_2',
          pr: 'PR_7',
          user: 'reviewer',
          state: 'PENDING',
          commit: SHA,
          body: '',
        },
      ],
    });
    const res = await create({ path: 'nope.ts', line: 1, body: 'x' });
    expect(res.status).toBe(422);
    expect(gh.opNames()).toEqual(['ReviewTarget', 'AddThread']);
    expect(gh.reviews).toHaveLength(1);
  });

  it('uses the pending review a concurrent request started', async () => {
    const gh = fakeCommentsGithub({
      failures: {
        StartReview: {
          errors: [{ type: 'UNPROCESSABLE', message: 'one pending review' }],
        },
      },
    });
    // The concurrent request's review appears between the two reads.
    const original = gh.fetchMock.getMockImplementation() as (
      i: string,
      init?: RequestInit,
    ) => Promise<Response>;
    gh.fetchMock.mockImplementation(async (i: string, init?: RequestInit) => {
      const op = init?.body
        ? /(?:query|mutation) (\w+)/.exec(
            JSON.parse(String(init.body)).query,
          )?.[1]
        : null;
      if (op === 'StartReview') {
        gh.reviews.push({
          id: 'PRR_race',
          pr: 'PR_7',
          user: 'reviewer',
          state: 'PENDING',
          commit: SHA,
          body: '',
        });
      }
      return original(i, init);
    });
    const res = await create({ path: 'src/a.ts', line: 1, body: 'x' });
    expect(res.status).toBe(201);
    const out = (await res.json()) as CreateReviewCommentResponse;
    expect(out.pendingReview.id).toBe('PRR_race');
    expect(gh.opNames()).toEqual([
      'ReviewTarget',
      'StartReview',
      'ReviewTarget',
      'AddThread',
    ]);
  });

  it.each([
    ['a rate limit', { status: 403, headers: { 'Retry-After': '5' } }, 429],
    ['a GitHub error', { status: 500 }, 502],
    ['a GitHub 401', { status: 401 }, 401],
  ])('maps %s on the write', async (_, failure, status) => {
    fakeCommentsGithub({ failures: { AddThread: failure } });
    const res = await create({ path: 'src/a.ts', line: 1, body: 'x' });
    expect(res.status).toBe(status);
  });

  it('answers 404 for a PR the caller cannot see', async () => {
    const gh = fakeCommentsGithub();
    const res = await app.request(
      '/repos/github/o/r/pr/8/review-comments',
      as('reviewer', 'POST', { path: 'src/a.ts', line: 1, body: 'x' }),
    );
    expect(res.status).toBe(404);
    expect(mutationsIn(gh.opNames())).toEqual([]);
  });

  it('rejects a request without a token, or with a bad body, before calling GitHub', async () => {
    const { fetchMock } = fakeCommentsGithub();
    const res = await app.request(`${PR_URL}/review-comments`, {
      method: 'POST',
      body: JSON.stringify({ path: 'a', line: 1, body: 'x' }),
    });
    expect(res.status).toBe(401);
    expect((await create({ path: 'a', line: 0, body: 'x' })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('POST …/review-threads/:id/replies', () => {
  it('holds a reply in a new pending review', async () => {
    const gh = fakeCommentsGithub(published());
    const res = await reply('PRRT_1', { body: 'Because' });
    expect(res.status).toBe(201);
    const out = (await res.json()) as ReplyReviewCommentResponse;
    expect(out.threadId).toBe('PRRT_1');
    expect(out.comment).toMatchObject({
      body: 'Because',
      pending: true,
      replyToId: 'PRRC_1',
      reviewId: out.pendingReview.id,
    });
    expect(gh.opNames()).toEqual(['ReviewTarget', 'StartReview', 'AddReply']);
    expect(gh.ops[2].variables.input).toEqual({
      pullRequestReviewThreadId: 'PRRT_1',
      pullRequestReviewId: out.pendingReview.id,
      body: 'Because',
    });
    // The thread's author doesn't see it yet.
    const theirs = await list('author');
    expect(theirs.out.files[0].threads[0].comments).toHaveLength(1);
  });

  it('adds a reply to an existing pending review, even one on an older commit', async () => {
    const base = published();
    const gh = fakeCommentsGithub({
      ...base,
      reviews: [
        ...base.reviews,
        {
          id: 'PRR_2',
          pr: 'PR_7',
          user: 'reviewer',
          state: 'PENDING',
          commit: OLD_SHA,
          body: '',
        },
      ],
    });
    const res = await reply('PRRT_1', { body: 'Because' });
    expect(res.status).toBe(201);
    expect(gh.opNames()).toEqual(['ReviewTarget', 'AddReply']);
    expect((await res.json()) as ReplyReviewCommentResponse).toMatchObject({
      pendingReview: { id: 'PRR_2', commitId: OLD_SHA, commentCount: 1 },
    });
  });

  it.each([
    ['a thread on another PR', 'PRRT_9'],
    ['a comment id', 'PRRC_1'],
    ['an unknown id', 'PRRT_404'],
    ["someone else's pending thread", 'PRRT_p'],
  ])('answers 404 for %s', async (_, id) => {
    const base = published();
    const gh = fakeCommentsGithub({
      reviews: [
        ...base.reviews,
        {
          id: 'PRR_9',
          pr: 'PR_9',
          user: 'author',
          state: 'COMMENTED',
          commit: SHA,
          body: '',
        },
        {
          id: 'PRR_p',
          pr: 'PR_7',
          user: 'other',
          state: 'PENDING',
          commit: SHA,
          body: '',
        },
      ],
      threads: [
        ...base.threads,
        { ...base.threads[0], id: 'PRRT_9', pr: 'PR_9' },
        { ...base.threads[0], id: 'PRRT_p' },
      ],
      comments: [
        ...base.comments,
        {
          ...base.comments[0],
          id: 'PRRC_9',
          thread: 'PRRT_9',
          review: 'PRR_9',
        },
        {
          ...base.comments[0],
          id: 'PRRC_p',
          thread: 'PRRT_p',
          review: 'PRR_p',
          user: 'other',
        },
      ],
    });
    const res = await reply(id, { body: 'x' });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'not_found' });
    expect(mutationsIn(gh.opNames())).toEqual([]);
  });

  it('answers 404 for a malformed id without calling GitHub', async () => {
    const { fetchMock } = fakeCommentsGithub(published());
    const res = await reply('a.b', { body: 'x' });
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an empty reply', async () => {
    const { fetchMock } = fakeCommentsGithub(published());
    expect((await reply('PRRT_1', { body: '  ' })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('PATCH and DELETE …/review-comments/:id', () => {
  const withPending = () => {
    const base = published();
    return {
      reviews: [
        ...base.reviews,
        {
          id: 'PRR_2',
          pr: 'PR_7',
          user: 'reviewer',
          state: 'PENDING',
          commit: SHA,
          body: '',
        },
        {
          id: 'PRR_3',
          pr: 'PR_7',
          user: 'reviewer',
          state: 'COMMENTED',
          commit: SHA,
          body: '',
        },
        {
          id: 'PRR_9',
          pr: 'PR_9',
          user: 'reviewer',
          state: 'COMMENTED',
          commit: SHA,
          body: '',
        },
      ],
      threads: [
        ...base.threads,
        { ...base.threads[0], id: 'PRRT_9', pr: 'PR_9' },
      ],
      comments: [
        ...base.comments,
        {
          ...base.comments[0],
          id: 'PRRC_pend',
          review: 'PRR_2',
          user: 'reviewer',
          replyTo: 'PRRC_1',
        },
        {
          ...base.comments[0],
          id: 'PRRC_pub',
          review: 'PRR_3',
          user: 'reviewer',
          replyTo: 'PRRC_1',
        },
        {
          ...base.comments[0],
          id: 'PRRC_9',
          thread: 'PRRT_9',
          review: 'PRR_9',
          user: 'reviewer',
        },
      ],
    };
  };

  it.each(['PRRC_pend', 'PRRC_pub'])(
    "edits the caller's own comment (%s)",
    async (id) => {
      const gh = fakeCommentsGithub(withPending());
      const res = await update(id, { body: 'Edited' });
      expect(res.status).toBe(200);
      const out = (await res.json()) as UpdateReviewCommentResponse;
      expect(out.comment).toMatchObject({
        id,
        body: 'Edited',
        pending: id === 'PRRC_pend',
      });
      expect(gh.opNames()).toEqual(['ReviewTarget', 'UpdateComment']);
    },
  );

  it.each([
    ['PATCH', () => update('PRRC_1', { body: 'x' })],
    ['DELETE', () => remove('PRRC_1')],
  ])("%s refuses someone else's comment", async (_, send) => {
    const gh = fakeCommentsGithub(withPending());
    const res = await send();
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'not_author' });
    expect(mutationsIn(gh.opNames())).toEqual([]);
  });

  it.each([
    ['a comment on another PR', 'PRRC_9'],
    ['a thread id', 'PRRT_1'],
    ['an unknown id', 'PRRC_404'],
  ])('answers 404 for %s', async (_, id) => {
    const gh = fakeCommentsGithub(withPending());
    for (const res of [await update(id, { body: 'x' }), await remove(id)]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ code: 'not_found' });
    }
    expect(mutationsIn(gh.opNames())).toEqual([]);
  });

  it('deletes a published comment', async () => {
    const gh = fakeCommentsGithub(withPending());
    const res = await remove('PRRC_pub');
    expect(res.status).toBe(204);
    expect(gh.comments.map((c) => c.id)).not.toContain('PRRC_pub');
    expect(gh.opNames()).toEqual(['ReviewTarget', 'DeleteComment']);
  });

  it('drops the pending review when its last comment is deleted', async () => {
    const gh = fakeCommentsGithub(withPending());
    const res = await remove('PRRC_pend');
    expect(res.status).toBe(204);
    expect(gh.opNames()).toEqual([
      'ReviewTarget',
      'DeleteComment',
      'DeleteReview',
    ]);
    expect(gh.reviews.map((r) => r.id)).not.toContain('PRR_2');
  });

  it('keeps a pending review that still holds comments', async () => {
    const gh = fakeCommentsGithub();
    await create({ path: 'src/a.ts', line: 1, body: 'a' });
    const second = (await (
      await create({ path: 'src/a.ts', line: 2, body: 'b' })
    ).json()) as CreateReviewCommentResponse;
    const res = await remove(second.thread.comments[0].id);
    expect(res.status).toBe(204);
    expect(gh.reviews).toHaveLength(1);
    expect(gh.opNames()).not.toContain('DeleteReview');
  });

  it('rejects an empty edit before calling GitHub', async () => {
    const { fetchMock } = fakeCommentsGithub(withPending());
    expect((await update('PRRC_pend', { body: '' })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Finish Review publishes pending comments', () => {
  it('turns private drafts (roots and replies) into published comments', async () => {
    fakeCommentsGithub(published());
    expect(
      (await create({ path: 'src/b.ts', line: 3, body: 'Root' })).status,
    ).toBe(201);
    expect((await reply('PRRT_1', { body: 'Reply' })).status).toBe(201);

    // Before: only the reviewer sees the drafts.
    const before = await list('author');
    expect(before.out.files.map((f) => f.path)).toEqual(['src/a.ts']);
    expect(before.out.files[0].threads[0].comments).toHaveLength(1);

    const res = await app.request(
      `${PR_URL}/reviews`,
      as('reviewer', 'POST', { event: 'COMMENT' }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()) as SubmitReviewResponse).toMatchObject({
      fromPending: true,
    });

    // After: everyone sees them, no longer pending.
    const after = await list('author');
    expect(after.out.files.map((f) => f.path)).toEqual([
      'src/a.ts',
      'src/b.ts',
    ]);
    const all = after.out.files.flatMap((f) =>
      f.threads.flatMap((t) => t.comments),
    );
    expect(all.map((c) => [c.body, c.pending])).toEqual([
      ['Why **this**?', false],
      ['Reply', false],
      ['Root', false],
    ]);
    expect((await list('reviewer')).out.pendingReview).toBeNull();
  });
});

describe('parseCreateComment', () => {
  const ok = { path: 'a.ts', line: 3, body: 'x' };
  it.each([
    [null, /JSON object/],
    [{ ...ok, path: '' }, /path/],
    [{ ...ok, path: 'a'.repeat(1025) }, /path/],
    [{ ...ok, line: 0 }, /line/],
    [{ ...ok, line: 1.5 }, /line/],
    [{ ...ok, side: 'right' }, /side/],
    [{ ...ok, startLine: -1 }, /startLine/],
    [{ ...ok, startSide: 'LEFT' }, /startSide needs startLine/],
    [{ ...ok, startLine: 4 }, /after line/],
    [
      { ...ok, startLine: 1, startSide: 'RIGHT', side: 'LEFT' },
      /LEFT and end on RIGHT/,
    ],
    [{ ...ok, body: '' }, /body/],
    [{ ...ok, body: 'x'.repeat(MAX_REVIEW_BODY + 1) }, /at most/],
    [{ ...ok, commitId: 'abc' }, /commitId/],
  ])('rejects %j', (input, message) => {
    expect(() => parseCreateComment(input)).toThrow(message);
  });

  it('fills in defaults and lowercases the sha', () => {
    expect(
      parseCreateComment({ ...ok, startLine: 1, commitId: 'A'.repeat(40) }),
    ).toEqual({
      ...ok,
      side: 'RIGHT',
      startLine: 1,
      startSide: 'RIGHT',
      commitId: 'a'.repeat(40),
    });
  });

  it('requires a body for edits and replies', () => {
    expect(() => parseCommentBody({})).toThrow(/body/);
    expect(parseCommentBody({ body: 'hi' })).toEqual({ body: 'hi' });
  });
});
