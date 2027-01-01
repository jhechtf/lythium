import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app.ts';
import type { StackSummaryResponse } from './types.ts';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

const repoRef = (owner: string) => ({
  name: 'r',
  full_name: `${owner}/r`,
  default_branch: 'main',
  owner: { login: owner },
});

/** An open PR; `fork` puts its head in another owner's repository. */
const pr = (
  number: number,
  head: string,
  base: string,
  over: {
    fork?: string;
    state?: string;
    merged?: boolean;
    draft?: boolean;
  } = {},
) => {
  const { fork, ...rest } = over;
  return {
    number,
    title: `PR ${number}`,
    body: null,
    html_url: `https://github.com/o/r/pull/${number}`,
    state: 'open',
    draft: false,
    merged: false,
    mergeable: true,
    mergeable_state: 'clean',
    user: { login: 'alice' },
    head: {
      ref: head,
      sha: `head${number}`,
      label: `${fork ?? 'o'}:${head}`,
      repo: repoRef(fork ?? 'o'),
    },
    base: {
      ref: base,
      sha: `base${number}`,
      label: `o:${base}`,
      repo: repoRef('o'),
    },
    labels: [],
    requested_reviewers: [],
    requested_teams: [],
    additions: number,
    deletions: 0,
    changed_files: 1,
    ...rest,
  };
};

type PR = ReturnType<typeof pr>;

const node = (over: Record<string, unknown> = {}) => ({
  additions: 10,
  deletions: 2,
  latestOpinionatedReviews: { nodes: [] },
  reviewRequests: { nodes: [] },
  commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
  ...over,
});

const rollup = (state: string) => ({
  commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] },
});

/** A fake GitHub holding `prs`. Records every request path (with query). */
function stub(
  prs: PR[],
  opts: {
    nodes?: Record<number, unknown>;
    errors?: unknown[];
    /** Answer instead of the fake for a matching request. */
    override?: (url: URL) => Response | undefined;
  } = {},
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      calls.push(url.pathname + url.search);
      const over = opts.override?.(url);
      if (over) return over;
      if (url.pathname === '/graphql') {
        const { query } = JSON.parse(String(init?.body)) as { query: string };
        const repository = Object.fromEntries(
          [...query.matchAll(/pullRequest\(number: (\d+)\)/g)].map(([, n]) => [
            `pr${n}`,
            opts.nodes && Number(n) in opts.nodes
              ? opts.nodes[Number(n)]
              : node(),
          ]),
        );
        return json({ data: { repository }, errors: opts.errors });
      }
      if (url.pathname.endsWith('/reviews')) return json([]);
      if (url.pathname.endsWith('/commits')) return json([]);
      if (url.pathname.endsWith('/check-runs')) return json({ check_runs: [] });
      const one = /\/pulls\/(\d+)$/.exec(url.pathname);
      if (one) {
        const found = prs.find((p) => p.number === Number(one[1]));
        return found ? json(found) : json({}, 404);
      }
      if (url.pathname.endsWith('/pulls')) {
        const q = url.searchParams;
        return json(
          prs.filter(
            (p) =>
              p.state === q.get('state') &&
              (!q.has('head') || p.head.label === q.get('head')) &&
              (!q.has('base') || p.base.ref === q.get('base')),
          ),
        );
      }
      return json({}, 404);
    }),
  );
  return calls;
}

const get = (n: number | string, source = 'github') =>
  app.request(`/repos/${source}/o/r/pr/${n}/stack`, {
    headers: { Authorization: 'Bearer t' },
  });

const summary = async (n: number) => {
  const res = await get(n);
  expect(res.status).toBe(200);
  return (await res.json()) as StackSummaryResponse;
};

const shape = (s: StackSummaryResponse) =>
  s.stack.map((p) => [p.number, p.role, p.parent]);

const LINE = [
  pr(1, 'a', 'main'),
  pr(2, 'b', 'a'),
  pr(3, 'c', 'b'),
  pr(4, 'd', 'c'),
];

afterEach(() => vi.unstubAllGlobals());

describe('GET …/stack', () => {
  it('lists parents and children around a middle-of-stack PR', async () => {
    stub(LINE);
    const body = await summary(2);
    expect(shape(body)).toEqual([
      [1, 'base', null],
      [2, 'selected', 1],
      [3, 'child', 2],
      [4, 'child', 3],
    ]);
    expect(body).toMatchObject({ position: 2, size: 4, truncated: false });
    expect(body.stack.map((p) => [p.head_ref, p.base_ref])).toEqual([
      ['a', 'main'],
      ['b', 'a'],
      ['c', 'b'],
      ['d', 'c'],
    ]);
  });

  it('never fetches diffs, and reads PR metadata in one request', async () => {
    const calls = stub(LINE);
    await summary(2);
    expect(calls.some((c) => /compare|\/files/.test(c))).toBe(false);
    expect(calls.filter((c) => c === '/graphql')).toHaveLength(1);
  });

  it('reports the blocking parent, as the details route does', async () => {
    stub(LINE);
    const body = await summary(4);
    expect(body).toMatchObject({ position: 4, size: 4, blocking_parent: 3 });
    expect(body.merge).toEqual({
      mergeable: false,
      blocked_by: [{ reason: 'blocked_by_parent', detail: '#3' }],
    });
    stub(LINE);
    const details = await app.request('/repos/github/o/r/pr/4', {
      headers: { Authorization: 'Bearer t' },
    });
    expect(((await details.json()) as { merge: unknown }).merge).toEqual(
      body.merge,
    );
  });

  it('has no blocker at the bottom of the stack', async () => {
    stub(LINE);
    const body = await summary(1);
    expect(body.blocking_parent).toBeNull();
    expect(body.merge).toEqual({ mergeable: true, blocked_by: [] });
  });

  it('returns a lone PR as a stack of one', async () => {
    stub([pr(1, 'a', 'main'), pr(9, 'other', 'main')]);
    const body = await summary(1);
    expect(shape(body)).toEqual([[1, 'selected', null]]);
    expect(body).toMatchObject({ position: 1, size: 1 });
  });

  it('includes every branch of a fork above, parents first', async () => {
    stub([
      pr(1, 'a', 'main'),
      pr(2, 'b', 'a'),
      pr(3, 'c', 'a'),
      pr(4, 'b2', 'b'),
      pr(5, 'c2', 'c'),
    ]);
    expect(shape(await summary(1))).toEqual([
      [1, 'selected', null],
      [2, 'child', 1],
      [3, 'child', 1],
      [4, 'child', 2],
      [5, 'child', 3],
    ]);
  });

  it('leaves out other branches off the PRs below', async () => {
    stub([pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'a')]);
    expect((await summary(2)).stack.map((p) => p.number)).toEqual([1, 2]);
  });

  it("does not take PRs targeting main as children of a fork's main", async () => {
    stub([
      pr(1, 'main', 'main', { fork: 'someone' }),
      pr(2, 'b', 'main'),
      pr(3, 'c', 'main'),
    ]);
    expect((await summary(1)).stack.map((p) => p.number)).toEqual([1]);
  });

  it('does not join stacks through a PR from the default branch', async () => {
    const release = pr(1, 'main', 'production');
    stub([release, pr(2, 'b', 'main')]);
    expect((await summary(1)).stack.map((p) => p.number)).toEqual([1]);
    expect((await summary(2)).stack.map((p) => p.number)).toEqual([2]);
  });

  it('ends on PRs based on each other', async () => {
    stub([pr(1, 'a', 'b'), pr(2, 'b', 'a')]);
    const body = await summary(1);
    expect(body.stack.map((p) => p.number)).toEqual([2, 1]);
    expect(body.truncated).toBe(false);
  });

  const line = (length: number) =>
    Array.from({ length }, (_, i) =>
      pr(i + 1, `b${i + 1}`, i === 0 ? 'main' : `b${i}`),
    );

  it.each([
    ['fits exactly', 20, 10, false, 1, 20],
    ['is too long above', 25, 1, true, 1, 20],
    ['is too long below', 25, 25, true, 6, 25],
    ['is too long on both sides', 30, 15, true, 1, 20],
  ])(
    'caps at 20 PRs when the stack %s',
    async (_l, length, at, truncated, first, last) => {
      stub(line(length));
      const body = await summary(at);
      const numbers = body.stack.map((p) => p.number);
      expect(body).toMatchObject({ size: 20, truncated });
      expect([numbers[0], numbers[19]]).toEqual([first, last]);
      expect(body.stack[body.position - 1]).toMatchObject({
        number: at,
        role: 'selected',
      });
    },
  );

  it('stays under the 50-request Workers limit at the cap', async () => {
    const calls = stub(line(30));
    await summary(15);
    expect(calls.length).toBeLessThan(50);
  });

  it('maps review, check and PR state', async () => {
    const review = (state: string, login = 'bob') => ({
      state,
      author: { login },
    });
    stub([LINE[0], LINE[1], LINE[2], pr(4, 'd', 'c', { draft: true })], {
      nodes: {
        1: node({
          ...rollup('SUCCESS'),
          latestOpinionatedReviews: { nodes: [review('APPROVED')] },
        }),
        2: node({
          ...rollup('FAILURE'),
          latestOpinionatedReviews: {
            nodes: [review('APPROVED'), review('CHANGES_REQUESTED', 'eve')],
          },
        }),
        // Bob was asked again after requesting changes: pending, not blocking.
        3: node({
          ...rollup('PENDING'),
          latestOpinionatedReviews: { nodes: [review('CHANGES_REQUESTED')] },
          reviewRequests: { nodes: [{ requestedReviewer: { login: 'bob' } }] },
        }),
        // A team has no login, but is still a pending review.
        4: node({ reviewRequests: { nodes: [{ requestedReviewer: {} }] } }),
      },
    });
    const { stack } = await summary(1);
    expect(stack.map((p) => [p.state, p.review_state, p.checks_state])).toEqual(
      [
        ['open', 'approved', 'passed'],
        ['open', 'changes_requested', 'failed'],
        ['open', 'in_review', 'running'],
        ['draft', 'in_review', 'none'],
      ],
    );
    expect(stack[0]).toMatchObject({ additions: 10, deletions: 2 });
  });

  it('reports unreadable checks as unknown, not none', async () => {
    stub([LINE[0]], { errors: [{ type: 'FORBIDDEN' }] });
    expect((await summary(1)).stack[0].checks_state).toBe('unknown');
  });

  it('answers for a merged PR', async () => {
    stub([pr(1, 'a', 'main', { state: 'closed', merged: true })]);
    const body = await summary(1);
    expect(body.stack[0].state).toBe('merged');
    expect(body.merge.blocked_by).toEqual([
      { reason: 'closed', detail: 'merged' },
    ]);
  });

  it.each([
    ['parent', (u: URL) => u.searchParams.has('head')],
    ['child', (u: URL) => u.searchParams.has('base')],
    ['metadata', (u: URL) => u.pathname === '/graphql'],
    ['reviews', (u: URL) => u.pathname.endsWith('/reviews')],
  ])('fails when the %s lookup fails', async (_label, matches) => {
    stub(LINE, {
      override: (u) => (matches(u) ? json({}, 500) : undefined),
    });
    expect((await get(2)).status).toBe(502);
  });

  it('fails when GitHub leaves a PR out of the metadata', async () => {
    stub(LINE, { nodes: { 3: null } });
    expect((await get(2)).status).toBe(502);
  });

  it.each([
    ['reviews are missing', { latestOpinionatedReviews: null }],
    ['review requests are missing', { reviewRequests: null }],
    [
      'reviews run past one page',
      {
        latestOpinionatedReviews: {
          nodes: [],
          pageInfo: { hasNextPage: true },
        },
      },
    ],
  ])("fails when a PR's %s", async (_label, over) => {
    stub(LINE, { nodes: { 3: node(over) }, errors: [{ type: 'FORBIDDEN' }] });
    expect((await get(2)).status).toBe(502);
  });

  it('does not call a complete 20-PR stack truncated', async () => {
    // The bottom PR targets a non-default branch with no PR of its own.
    stub(
      Array.from({ length: 20 }, (_, i) =>
        pr(i + 1, `b${i + 1}`, i === 0 ? 'release' : `b${i}`),
      ),
    );
    const body = await summary(20);
    expect(body).toMatchObject({ size: 20, truncated: false });
  });

  it('rejects bad requests before calling GitHub', async () => {
    const calls = stub(LINE);
    expect((await get(2, 'gitlab')).status).toBe(400);
    expect((await get('x')).status).toBe(400);
    expect((await app.request('/repos/github/o/r/pr/2/stack')).status).toBe(
      401,
    );
    expect(calls).toEqual([]);
  });

  it('404s for an unknown PR', async () => {
    stub(LINE);
    expect((await get(99)).status).toBe(404);
  });
});
