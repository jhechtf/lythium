import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './app.ts';
import {
  clearInboxCache,
  INBOX_CACHE_MAX,
  INBOX_CACHE_PER_TOKEN_MAX,
  INBOX_CACHE_TTL_MS,
  inboxCacheSize,
  inboxRequest,
  inboxStatuses,
  latestRequestTo,
  MAX_CANDIDATES,
} from './inbox.ts';
import type { InboxFlatResponse, InboxGroupedResponse } from './types.ts';

interface FakePR {
  repo: string;
  number: number;
  title?: string;
  author?: string;
  additions?: number;
  deletions?: number;
  /** Issue comments. */
  comments?: number;
  /** Comment count of each inline review thread. */
  threads?: number[];
  /** Real thread total when more than `threads` were returned. */
  threadsTotal?: number;
  /** Latest opinionated review states, one per reviewer. */
  reviews?: string[];
  /** [reviewer login or null (team), createdAt] review_requested events. */
  requests?: [string | null, string][];
  /** GraphQL `state` on authored nodes; OPEN by default. */
  state?: 'OPEN' | 'CLOSED' | 'MERGED';
}

const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), { status, headers });

interface Call {
  url: string;
  auth: string | null;
  query: string;
  variables?: {
    scope?: string;
    authored?: string;
    match: string;
    authoredMatch?: string;
    hasMatch?: boolean;
  };
  /** Warm `q` misses send only the hit search: no viewer or PR metadata. */
  matchOnly: boolean;
}
let calls: Call[] = [];

const prNode = (p: FakePR) => ({
  number: p.number,
  title: p.title ?? `PR ${p.number}`,
  url: `https://github.com/${p.repo}/pull/${p.number}`,
  additions: p.additions ?? 1,
  deletions: p.deletions ?? 2,
  author: { login: p.author ?? 'alice' },
  repository: { nameWithOwner: p.repo },
  comments: { totalCount: p.comments ?? 0 },
  reviewThreads: {
    totalCount: p.threadsTotal ?? (p.threads ?? []).length,
    nodes: (p.threads ?? []).map((n) => ({ comments: { totalCount: n } })),
  },
  latestOpinionatedReviews: {
    totalCount: (p.reviews ?? []).length,
    nodes: (p.reviews ?? []).map((state) => ({ state })),
  },
  timelineItems: {
    totalCount: (p.requests ?? []).length,
    // `last: 20`: GitHub returns the newest 20 events.
    nodes: (p.requests ?? []).slice(-20).map(([who, at]) => ({
      createdAt: at,
      requestedReviewer: who === null ? {} : { login: who },
    })),
  },
});

/** An authored-search node: the scope fields plus `state`, no request events. */
const authoredNode = (p: FakePR) => {
  const { timelineItems: _, ...rest } = prNode({ author: 'me', ...p });
  return { ...rest, state: p.state ?? 'OPEN' };
};

/**
 * Stub GitHub's GraphQL endpoint: `scope` PRs are the review requests,
 * `authored` the `author:@me` search, `matches` / `authoredMatches` the hits
 * for each `q` search (any request with `hasMatch`).
 */
function stubGithub(opts: {
  scope: FakePR[];
  /** Hits of the caller's own open PR search (author defaults to the viewer). */
  authored?: FakePR[];
  authoredCount?: number;
  /** Drop the authored search from the response. */
  noAuthored?: boolean;
  matches?: FakePR[];
  authoredMatches?: FakePR[];
  authoredMatchCount?: number;
  /** Hits per search string (`scope + q`); overrides `matches`. */
  matchFn?: (match: string) => FakePR[];
  viewer?: string;
  /** Reported issueCount of the scope search. */
  scopeCount?: number;
  matchCount?: number;
  /** A node GitHub couldn't return (e.g. SAML-protected org). */
  nullNodeAt?: number;
  /** Errors returned next to data (partial read), or instead of it. */
  errors?: { type?: string; message?: string }[];
  noData?: boolean;
  status?: number;
  headers?: HeadersInit;
}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get('Authorization');
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        query?: string;
        variables?: Call['variables'];
      };
      const query = body.query ?? '';
      const matchOnly = /query InboxMatch/.test(query);
      calls.push({ url, auth, query, variables: body.variables, matchOnly });
      if (opts.status)
        return json({ message: 'nope' }, opts.status, opts.headers);
      if (opts.noData) return json({ data: null, errors: opts.errors });
      const v = body.variables;
      const hits = opts.matchFn
        ? opts.matchFn(v?.match ?? '')
        : (opts.matches ?? []);
      const authoredHits = opts.matchFn
        ? opts.matchFn(v?.authoredMatch ?? '')
        : (opts.authoredMatches ?? []);
      const keyNode = (m: FakePR) => ({
        number: m.number,
        repository: { nameWithOwner: m.repo },
      });
      const matchedData = {
        matched: {
          issueCount: opts.matchCount ?? hits.length,
          nodes: hits.map(keyNode),
        },
        matchedAuthored: {
          issueCount: opts.authoredMatchCount ?? authoredHits.length,
          nodes: authoredHits.map(keyNode),
        },
      };
      if (matchOnly)
        return json({
          data: matchedData,
          ...(opts.errors ? { errors: opts.errors } : {}),
        });
      const scopeNodes: unknown[] = opts.scope.map(prNode);
      if (opts.nullNodeAt !== undefined) scopeNodes[opts.nullNodeAt] = null;
      return json({
        data: {
          viewer: { login: opts.viewer ?? 'me' },
          rateLimit: {
            cost: 7,
            remaining: 4993,
            resetAt: '2026-01-01T00:00:00Z',
          },
          scope: {
            issueCount: opts.scopeCount ?? opts.scope.length,
            nodes: scopeNodes,
          },
          ...(opts.noAuthored
            ? {}
            : {
                authored: {
                  issueCount:
                    opts.authoredCount ?? (opts.authored ?? []).length,
                  nodes: (opts.authored ?? []).map(authoredNode),
                },
              }),
          ...(v?.hasMatch ? matchedData : {}),
        },
        ...(opts.errors ? { errors: opts.errors } : {}),
      });
    }),
  );
}

const get = (qs = '', token: string | null = 't') =>
  app.request(`/inbox${qs}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  clearInboxCache();
  vi.unstubAllGlobals();
});

const sample: FakePR[] = [
  {
    repo: 'o/a',
    number: 1,
    comments: 2,
    threads: [1, 2],
    requests: [
      ['me', '2026-01-01T00:00:00Z'],
      ['me', '2026-03-01T00:00:00Z'],
      ['other', '2026-05-01T00:00:00Z'],
      [null, '2026-06-01T00:00:00Z'],
    ],
  },
  {
    repo: 'o/b',
    number: 2,
    reviews: ['APPROVED'],
    requests: [['me', '2026-02-01T00:00:00Z']],
  },
  {
    repo: 'o/a',
    number: 3,
    reviews: ['APPROVED', 'CHANGES_REQUESTED'],
    requests: [['me', '2026-04-01T00:00:00Z']],
  },
  { repo: 'o/b', number: 4 }, // no known request time
];

describe('inbox helpers', () => {
  it("derives independent statuses from each reviewer's latest decision", () => {
    expect(inboxStatuses([])).toEqual(['open']);
    // DISMISSED / COMMENTED are not decisions
    expect(
      inboxStatuses([{ state: 'DISMISSED' }, { state: 'COMMENTED' }]),
    ).toEqual(['open']);
    expect(
      inboxStatuses([{ state: 'APPROVED' }, { state: 'CHANGES_REQUESTED' }]),
    ).toEqual(['changes_requested', 'approved']);
    expect(inboxStatuses([{ state: 'APPROVED' }, {}])).toEqual(['approved']);
  });

  it('picks the latest request aimed at the caller', () => {
    const ev = (who: string | null, at: string) => ({
      createdAt: at,
      requestedReviewer: who === null ? {} : { login: who },
    });
    expect(
      latestRequestTo([ev('Me', '1'), ev('me', '3'), ev('x', '9')], 'me'),
    ).toBe('3');
    expect(latestRequestTo([ev('x', '9'), ev(null, '8')], 'me')).toBeNull();
    // null reviewer / missing fields are ignored safely
    expect(
      latestRequestTo(
        [{ requestedReviewer: null, createdAt: '1' }, {}, { createdAt: 2 }],
        'me',
      ),
    ).toBeNull();
  });
});

describe('GET /inbox', () => {
  it('returns the flat shape with every field, ordered', async () => {
    stubGithub({ scope: sample });
    const res = await get();
    expect(res.status).toBe(200);
    const body = (await res.json()) as InboxFlatResponse;
    expect(body.group_by).toBe('none');
    expect(body.items.map((i) => `${i.repository}#${i.number}`)).toEqual([
      'o/a#3',
      'o/a#1',
      'o/b#2',
      'o/b#4',
    ]);
    expect(body.items[1]).toEqual({
      repository: 'o/a',
      number: 1,
      title: 'PR 1',
      html_url: 'https://github.com/o/a/pull/1',
      author: 'alice',
      statuses: ['open'],
      comments: 5,
      additions: 1,
      deletions: 2,
      requested_at: '2026-03-01T00:00:00Z',
    });
    expect(body.items[3].requested_at).toBeNull();
    expect(body.counts).toEqual({
      total: 4,
      pending: 4,
      status: { open: 2, changes_requested: 1, approved: 2 },
    });
    expect(body.repositories).toEqual([
      { name: 'o/a', count: 2 },
      { name: 'o/b', count: 2 },
    ]);
    expect(body.pagination).toEqual({
      page: 1,
      per_page: 25,
      total: 4,
      total_pages: 1,
    });
    expect(body.complete).toBe(true);
  });

  it('groups the same page by repository', async () => {
    stubGithub({ scope: sample });
    const body = (await (
      await get('?group_by=repository&per_page=3')
    ).json()) as InboxGroupedResponse;
    expect(body.group_by).toBe('repository');
    expect(
      body.groups.map((g) => [g.repository, g.items.map((i) => i.number)]),
    ).toEqual([
      ['o/a', [3, 1]],
      ['o/b', [2]],
    ]);
    expect(body.pagination.total).toBe(4);
    expect(body.pagination.total_pages).toBe(2);
  });

  it('paginates before grouping and handles page boundaries', async () => {
    stubGithub({ scope: sample });
    const p2 = (await (
      await get('?group_by=repository&per_page=3&page=2')
    ).json()) as InboxGroupedResponse;
    expect(p2.groups).toEqual([
      expect.objectContaining({
        repository: 'o/b',
        items: [expect.objectContaining({ number: 4 })],
      }),
    ]);
    const p9 = (await (
      await get('?per_page=3&page=9')
    ).json()) as InboxFlatResponse;
    expect(p9.items).toEqual([]);
    expect(p9.pagination.total).toBe(4);
  });

  it('filters by status, repo and q, but counts stay whole-inbox', async () => {
    stubGithub({ scope: sample, matches: [sample[2], sample[1]] });
    const body = (await (
      await get('?status=approved&repo=O/A&q=foo')
    ).json()) as InboxFlatResponse;
    expect(body.items.map((i) => i.number)).toEqual([3]);
    expect(body.pagination.total).toBe(1);
    expect(body.counts.pending).toBe(4);
    expect(body.counts.status).toEqual({
      open: 2,
      changes_requested: 1,
      approved: 2,
    });
    expect(body.repositories).toHaveLength(2);
  });

  it('filters on each status', async () => {
    stubGithub({ scope: sample });
    const by = async (s: string) =>
      (
        (await (await get(`?status=${s}`)).json()) as InboxFlatResponse
      ).items.map((i) => i.number);
    expect(await by('open')).toEqual([1, 4]);
    expect(await by('changes_requested')).toEqual([3]);
    expect(await by('approved')).toEqual([3, 2]);
  });

  it('never widens the inbox beyond the scope search (q hits outside it are dropped)', async () => {
    stubGithub({
      scope: [sample[0]],
      matches: [{ repo: 'o/x', number: 99 }, sample[0]],
    });
    const body = (await (await get('?q=foo')).json()) as InboxFlatResponse;
    expect(body.items.map((i) => i.number)).toEqual([1]);
    // the q search is the mandatory scope plus q, in the same request
    const v = calls[0].variables;
    expect(v?.hasMatch).toBe(true);
    expect(v?.match).toContain('review-requested:@me');
    expect(v?.match).toContain('is:open');
    expect(v?.match.endsWith(' foo')).toBe(true);
    expect(v?.scope).not.toContain('foo');
  });

  it.each([
    'foo OR bar',
    '(foo)',
    'review-requested:other',
    '-review-requested:@me',
    'user-review-requested:@me',
    'is:merged',
    'state:closed',
    'type:issue',
    'reviewed-by:me',
    'x'.repeat(300),
  ])('rejects scope-breaking q %j', async (q) => {
    stubGithub({ scope: sample });
    const res = await get(`?q=${encodeURIComponent(q)}`);
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('accepts GitHub qualifiers that only narrow', async () => {
    stubGithub({ scope: sample, matches: [sample[0]] });
    const res = await get(
      `?q=${encodeURIComponent('foo author:alice label:bug')}`,
    );
    expect(res.status).toBe(200);
  });

  it.each([
    'status=bogus',
    'repo=nope',
    'repo=a/b/c',
    'repo=../x',
    'group_by=team',
    'page=0',
    'page=abc',
    'per_page=0',
    'per_page=101',
    'per_page=-1',
  ])('400s on malformed params (%s)', async (qs) => {
    stubGithub({ scope: sample });
    const res = await get(`?${qs}`);
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('401s without a token', async () => {
    stubGithub({ scope: sample });
    expect((await get('', null)).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('keeps cache per token', async () => {
    stubGithub({ scope: sample });
    await get('', 'token-a');
    calls = [];
    await get('', 'token-a');
    expect(calls).toHaveLength(0);
    await get('', 'token-b');
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.auth === 'Bearer token-b')).toBe(true);
  });

  it('scopes the search to review-requested:@me with the caller token', async () => {
    stubGithub({ scope: sample });
    await get('', 'secret-token');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.github.com/graphql');
    expect(calls[0].auth).toBe('Bearer secret-token');
    expect(calls[0].variables).toMatchObject({
      scope: expect.stringContaining('review-requested:@me'),
      hasMatch: false,
    });
    expect(calls[0].variables?.scope).toContain('is:pr is:open');
  });

  it.each([
    ['without q', ''],
    ['with q', '?q=foo'],
  ])(
    'reads a cold 100-PR inbox %s in a bounded number of requests',
    async (_n, qs) => {
      const many: FakePR[] = Array.from({ length: MAX_CANDIDATES }, (_, i) => ({
        repo: `o/r${i % 7}`,
        number: i + 1,
        comments: 1,
        threads: [1],
        reviews: ['APPROVED'],
        requests: [
          ['me', `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z`],
        ],
      }));
      stubGithub({ scope: many, matches: many.slice(0, 10) });
      const res = await get(qs, 'tok');
      expect(res.status).toBe(200);
      const body = (await res.json()) as InboxFlatResponse;
      expect(body.counts.pending).toBe(MAX_CANDIDATES);
      expect(body.complete).toBe(true);
      // one GraphQL request carries search, metadata and viewer: no per-PR REST
      expect(calls).toHaveLength(1);
      expect(calls.every((c) => c.url.endsWith('/graphql'))).toBe(true);
      expect(
        calls.some((c) => /\/(pulls|issues|reviews|timeline)/.test(c.url)),
      ).toBe(false);
      expect(calls.every((c) => c.auth === 'Bearer tok')).toBe(true);
      expect(calls[0].variables?.hasMatch).toBe(qs !== '');
    },
  );

  it('reuses a fully-read inbox for the same token and q', async () => {
    stubGithub({ scope: sample });
    await get();
    await get();
    expect(calls).toHaveLength(1);
    await get('', 'other-token');
    expect(calls).toHaveLength(2);
    expect(calls[1].auth).toBe('Bearer other-token');
  });

  it('counts inline review comments with issue comments', async () => {
    stubGithub({
      scope: [{ repo: 'o/a', number: 1, comments: 4, threads: [3, 1, 2] }],
    });
    const body = (await (await get()).json()) as InboxFlatResponse;
    expect(body.items[0].comments).toBe(10);
  });

  it('keeps the latest request to the caller, null when none or unavailable', async () => {
    stubGithub({
      scope: [
        { repo: 'o/a', number: 1, requests: [['me', '2026-01-01T00:00:00Z']] },
        {
          repo: 'o/a',
          number: 2,
          requests: [
            ['x', '2026-05-01T00:00:00Z'],
            [null, '2026-06-01T00:00:00Z'],
          ],
        },
        { repo: 'o/a', number: 3 },
      ],
    });
    const body = (await (await get()).json()) as InboxFlatResponse;
    expect(body.items.map((i) => [i.number, i.requested_at])).toEqual([
      [1, '2026-01-01T00:00:00Z'],
      [3, null],
      [2, null],
    ]);
  });

  it('marks the inbox incomplete past the read cap', async () => {
    stubGithub({ scope: sample, scopeCount: 500 });
    const body = (await (await get()).json()) as InboxFlatResponse;
    expect(body.complete).toBe(false);
    expect(body.items).toHaveLength(4);
  });

  it('marks incomplete when the q search is partial', async () => {
    stubGithub({ scope: sample, matches: [sample[0]], matchCount: 5000 });
    const body = (await (await get('?q=foo')).json()) as InboxFlatResponse;
    expect(body.complete).toBe(false);
  });

  it('drops a PR GitHub could not return and marks the inbox incomplete', async () => {
    stubGithub({
      scope: sample,
      nullNodeAt: 1,
      errors: [{ type: 'FORBIDDEN', message: 'SAML enforcement' }],
    });
    const body = (await (await get()).json()) as InboxFlatResponse;
    expect(body.items.map((i) => i.number)).not.toContain(2);
    expect(body.counts.pending).toBe(3);
    expect(body.complete).toBe(false);
  });

  it('marks incomplete when a bounded list is cut short', async () => {
    const big: FakePR = {
      repo: 'o/a',
      number: 1,
      reviews: ['APPROVED'],
    };
    stubGithub({ scope: [big] });
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
      const res = await real(u, i);
      const b = await res.json();
      b.data.scope.nodes[0].latestOpinionatedReviews.totalCount = 500;
      return json(b);
    });
    const body = (await (await get()).json()) as InboxFlatResponse;
    expect(body.complete).toBe(false);
  });

  it('does not mark the inbox incomplete for a PR with more than 100 threads', async () => {
    const threads = Array.from({ length: 100 }, () => 2);
    stubGithub({
      scope: [
        {
          repo: 'o/a',
          number: 1,
          comments: 5,
          threads,
          threadsTotal: 350,
          reviews: ['APPROVED'],
        },
        { repo: 'o/b', number: 2 },
      ],
    });
    const body = (await (await get()).json()) as InboxFlatResponse;
    expect(body.complete).toBe(true);
    // lower bound: issue comments + the 100 fetched threads
    expect(body.items.find((i) => i.number === 1)?.comments).toBe(205);
    expect(body.items.map((i) => i.number).sort()).toEqual([1, 2]);
    expect(body.counts.pending).toBe(2);
    expect(body.items.find((i) => i.number === 1)?.statuses).toEqual([
      'approved',
    ]);
  });

  it('still marks incomplete when reviews are cut, with or without cut threads', async () => {
    for (const threadsTotal of [undefined, 350]) {
      clearInboxCache();
      stubGithub({
        scope: [
          {
            repo: 'o/a',
            number: 1,
            reviews: ['APPROVED'],
            threads: [1],
            threadsTotal,
          },
        ],
      });
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
        const b = await (await real(u, i)).json();
        b.data.scope.nodes[0].latestOpinionatedReviews.totalCount = 500;
        return json(b);
      });
      const body = (await (await get()).json()) as InboxFlatResponse;
      expect(body.complete).toBe(false);
    }
  });

  describe('request-event window', () => {
    const ev = (n: number, who: string): [string, string][] =>
      Array.from({ length: n }, (_, i) => [
        who,
        `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
      ]);
    const run = async (requests: [string, string][]) => {
      clearInboxCache();
      stubGithub({ scope: [{ repo: 'o/a', number: 1, requests }] });
      return (await (await get()).json()) as InboxFlatResponse;
    };

    it('asks GitHub for the event count', async () => {
      stubGithub({ scope: sample });
      const real = globalThis.fetch;
      let query = '';
      vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
        query = String(JSON.parse(String(i.body)).query);
        return real(u, i);
      });
      await get();
      expect(query).toMatch(/timelineItems\([^)]*\) \{\s*totalCount/);
    });

    it('is unknown and incomplete when the viewer is outside a cut window', async () => {
      // the viewer's request is the oldest of 21; the newest 20 are someone else's
      const body = await run([
        ['me', '2025-12-01T00:00:00Z'],
        ...ev(20, 'bob'),
      ]);
      expect(body.items).toHaveLength(1);
      expect(body.items[0].requested_at).toBeNull();
      expect(body.complete).toBe(false);
    });

    it('is exact and complete when the viewer is inside a cut window', async () => {
      const body = await run([
        ['me', '2025-12-01T00:00:00Z'],
        ...ev(19, 'bob'),
        ['me', '2026-02-01T00:00:00Z'],
      ]);
      expect(body.items[0].requested_at).toBe('2026-02-01T00:00:00Z');
      expect(body.complete).toBe(true);
    });

    it('stays null and complete when the history was fully read', async () => {
      const body = await run(ev(3, 'bob'));
      expect(body.items[0].requested_at).toBeNull();
      expect(body.complete).toBe(true);
    });

    it('is not cut when the total equals the bound', async () => {
      const body = await run(ev(20, 'bob'));
      expect(body.items[0].requested_at).toBeNull();
      expect(body.complete).toBe(true);
    });
  });

  describe('rate-limit measurement', () => {
    it('sends viewer and rateLimit in the one production query', async () => {
      stubGithub({ scope: sample });
      let sent = '';
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
        sent = String(JSON.parse(String(i.body)).query);
        return real(u, i);
      });
      await get();
      expect(sent).toBe(inboxRequest('').query);
      expect(sent).toMatch(/viewer \{ login \}/);
      expect(sent).toMatch(/rateLimit \{ cost remaining resetAt \}/);
      // comment totals still come from each thread's comments
      expect(sent).toMatch(
        /reviewThreads\([^)]*\) \{[^}]*nodes \{ comments \{ totalCount \} \}/,
      );
    });

    it('does not leak rateLimit into the response and still caches', async () => {
      stubGithub({ scope: sample });
      const res = await get();
      expect(JSON.stringify(await res.json())).not.toMatch(
        /rateLimit|remaining|resetAt/,
      );
      await get();
      expect(calls).toHaveLength(1);
    });
  });

  describe('scope cached apart from q', () => {
    const load = (token: string, q = '') =>
      get(q ? `?q=${encodeURIComponent(q)}` : '', token);
    const numbers = async (res: Response) =>
      ((await res.json()) as InboxFlatResponse).items.map((i) => i.number);
    const requests = async (fn: () => unknown) => {
      const before = calls.length;
      await fn();
      return calls.length - before;
    };
    const heavy = /viewer|reviewThreads|latestOpinionatedReviews|timelineItems/;
    const hits = (match: string): FakePR[] =>
      match.endsWith(' a')
        ? [sample[0], { repo: 'x/outside', number: 99 }]
        : match.endsWith(' b')
          ? [sample[1]]
          : [];
    afterEach(() => vi.useRealTimers());

    it('empty → A → B → A → empty: one scope read, two light searches', async () => {
      stubGithub({ scope: sample, matchFn: hits });
      const all = await numbers(await load('t'));
      expect(all).toHaveLength(sample.length);
      // outside-scope hits are excluded by the intersection
      expect(await numbers(await load('t', 'a'))).toEqual([sample[0].number]);
      expect(await numbers(await load('t', 'b'))).toEqual([sample[1].number]);
      expect(await numbers(await load('t', 'a'))).toEqual([sample[0].number]);
      expect(await numbers(await load('t'))).toEqual(all);
      expect(calls).toHaveLength(3);
      expect(calls[0].matchOnly).toBe(false);
      expect(calls[0].variables?.hasMatch).toBe(false);
      for (const c of calls.slice(1)) {
        expect(c.matchOnly).toBe(true);
        expect(c.query).not.toMatch(heavy);
        expect(c.query).toMatch(/search\(/);
        expect(c.variables).toEqual({
          match: expect.stringMatching(/review-requested:@me .* [ab]$/),
          authoredMatch: expect.stringMatching(/author:@me .* [ab]$/),
        });
      }
    });

    it('cold q is one request; a different q then reads only hits', async () => {
      stubGithub({ scope: sample, matchFn: hits });
      await load('t', 'a');
      expect(calls).toHaveLength(1);
      expect(calls[0].matchOnly).toBe(false);
      expect(calls[0].variables?.hasMatch).toBe(true);
      expect(await numbers(await load('t', 'b'))).toEqual([sample[1].number]);
      expect(calls).toHaveLength(2);
      expect(calls[1].matchOnly).toBe(true);
      // whole-scope counts are unchanged by q
      const body = (await (await load('t', 'b')).json()) as InboxFlatResponse;
      expect(body.counts.pending).toBe(sample.length);
    });

    it('q churn beyond the per-token cap does not re-read the scope', async () => {
      stubGithub({ scope: sample, matchFn: hits });
      await load('t');
      for (let i = 0; i < 3 * INBOX_CACHE_PER_TOKEN_MAX; i++)
        await load('t', `churn${i}`);
      const before = calls.length;
      await load('t');
      expect(calls).toHaveLength(before);
      expect(calls.filter((c) => !c.matchOnly)).toHaveLength(1);
    });

    it('does not slide the TTL, and a refreshed scope drops its matches', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      stubGithub({ scope: sample, matchFn: hits });
      await load('t'); // scope expires at +30s
      vi.advanceTimersByTime(20_000);
      await load('t', 'a'); // match tied to that scope
      vi.advanceTimersByTime(9_000);
      expect(await requests(() => load('t', 'a'))).toBe(0);
      expect(await requests(() => load('t'))).toBe(0);
      vi.advanceTimersByTime(2_000); // 31s: reads above didn't extend anything
      const before = calls.length;
      await load('t');
      expect(calls).toHaveLength(before + 1);
      expect(calls[before].matchOnly).toBe(false);
      // the old match must not compose with the new scope: re-read, lightly
      await load('t', 'a');
      expect(calls).toHaveLength(before + 2);
      expect(calls[before + 1].matchOnly).toBe(true);
    });

    it('an expired scope is re-read in full even if a match is newer', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      stubGithub({ scope: sample, matchFn: hits });
      await load('t');
      vi.advanceTimersByTime(29_000);
      await load('t', 'b');
      vi.advanceTimersByTime(2_000);
      const before = calls.length;
      await load('t', 'b');
      expect(calls).toHaveLength(before + 1);
      expect(calls[before].matchOnly).toBe(false);
    });

    it('keeps tokens apart', async () => {
      stubGithub({ scope: sample, matchFn: hits });
      await load('one', 'a');
      await load('two', 'a');
      expect(calls).toHaveLength(2);
      expect(calls.map((c) => c.auth)).toEqual(['Bearer one', 'Bearer two']);
      expect(calls.every((c) => !c.matchOnly)).toBe(true);
    });

    it('a partial match does not taint the scope or later unfiltered loads', async () => {
      stubGithub({ scope: sample, matchFn: hits });
      await load('t');
      stubGithub({ scope: sample, matchFn: hits, matchCount: 500 });
      const q = (await (await load('t', 'a')).json()) as InboxFlatResponse;
      expect(q.complete).toBe(false);
      const plain = (await (await load('t')).json()) as InboxFlatResponse;
      expect(plain.complete).toBe(true);
      expect(calls).toHaveLength(2); // scope, then the one match read
    });

    it('does not cache a match read with errors, and recovers; scope stays warm', async () => {
      stubGithub({ scope: sample, matchFn: hits });
      await load('t');
      stubGithub({
        scope: sample,
        matchFn: hits,
        errors: [{ type: 'INTERNAL', message: 'x' }],
      });
      const failed = (await (await load('t', 'a')).json()) as InboxFlatResponse;
      expect(failed.complete).toBe(false);
      expect(await requests(() => load('t'))).toBe(0); // scope untouched
      stubGithub({ scope: sample, matchFn: hits });
      const ok = (await (await load('t', 'a')).json()) as InboxFlatResponse;
      expect(ok.complete).toBe(true);
      expect(await requests(() => load('t', 'a'))).toBe(0);
    });

    it('a failed match read is an error, not an empty result, and recovers', async () => {
      stubGithub({ scope: sample, matchFn: hits });
      await load('t');
      stubGithub({ scope: sample, noData: true, errors: [{ type: 'X' }] });
      expect((await load('t', 'a')).status).toBe(502);
      stubGithub({ scope: sample, matchFn: hits });
      expect(await numbers(await load('t', 'a'))).toEqual([sample[0].number]);
    });
  });

  it('does not cache a partial read: the next load re-reads and recovers', async () => {
    const flaky: FakePR = {
      repo: 'o/a',
      number: 1,
      requests: [['me', '2026-03-01T00:00:00Z']],
    };
    const other: FakePR = {
      repo: 'o/b',
      number: 2,
      requests: [['me', '2026-02-01T00:00:00Z']],
    };
    // first read: the PR's metadata couldn't be returned
    stubGithub({
      scope: [flaky, other],
      nullNodeAt: 0,
      errors: [{ type: 'INTERNAL', message: 'timeout' }],
    });
    const first = (await (await get()).json()) as InboxFlatResponse;
    expect(first.items.map((i) => i.number)).toEqual([2]);
    expect(first.complete).toBe(false);
    expect(calls).toHaveLength(1);

    // recovered, no cache clearing
    stubGithub({ scope: [flaky, other] });
    const second = (await (await get()).json()) as InboxFlatResponse;
    expect(calls).toHaveLength(2);
    expect(second.items[0].number).toBe(1);
    expect(second.items[0].requested_at).toBe('2026-03-01T00:00:00Z');
    expect(second.complete).toBe(true);

    // the recovered read is cached
    await get();
    expect(calls).toHaveLength(2);
  });

  it('still caches a successful read with no request timestamps', async () => {
    stubGithub({ scope: [{ repo: 'o/a', number: 1 }] });
    const first = (await (await get()).json()) as InboxFlatResponse;
    expect(first.items[0].requested_at).toBeNull();
    await get();
    expect(calls).toHaveLength(1);
  });

  it('maps upstream failures', async () => {
    const cases: [Parameters<typeof stubGithub>[0], number][] = [
      [{ scope: sample, status: 401 }, 401],
      [{ scope: sample, status: 403 }, 403],
      [{ scope: sample, status: 429, headers: { 'Retry-After': '30' } }, 429],
      [
        {
          scope: sample,
          status: 403,
          headers: { 'x-ratelimit-remaining': '0', 'Retry-After': '9' },
        },
        429,
      ],
      [{ scope: sample, status: 404 }, 502],
      [{ scope: sample, status: 500 }, 502],
      [
        { scope: sample, noData: true, errors: [{ type: 'RATE_LIMITED' }] },
        429,
      ],
      [{ scope: sample, noData: true, errors: [{ message: 'boom' }] }, 502],
    ];
    for (const [opts, status] of cases) {
      clearInboxCache();
      stubGithub(opts);
      const res = await get();
      expect(res.status).toBe(status);
      const retry = (opts.headers as Record<string, string> | undefined)?.[
        'Retry-After'
      ];
      if (retry && status === 429)
        expect(res.headers.get('Retry-After')).toBe(retry);
    }
  });

  it('never turns a failed read into an empty inbox', async () => {
    stubGithub({ scope: [], noData: true, errors: [{ message: 'x' }] });
    expect((await get()).status).toBe(502);
    // and a failure is not cached
    stubGithub({ scope: [] });
    const ok = await get();
    expect(ok.status).toBe(200);
  });

  it('maps network errors and timeouts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network');
      }),
    );
    expect((await get()).status).toBe(502);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw Object.assign(new Error('t'), { name: 'TimeoutError' });
      }),
    );
    expect((await get()).status).toBe(504);
  });

  it('bounds the whole read by one timed request and recovers after a stall', async () => {
    // The whole inbox is one outbound request carrying a timeout signal, so
    // there is no per-PR fan-out for a deadline to cut off.
    const signals: (AbortSignal | null | undefined)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string, init?: RequestInit) => {
        signals.push(init?.signal);
        throw Object.assign(new Error('stalled'), { name: 'TimeoutError' });
      }),
    );
    expect((await get()).status).toBe(504);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0]?.aborted).toBe(false);

    // The timeout isn't cached: the next load re-reads and succeeds.
    stubGithub({ scope: sample });
    const ok = await get();
    expect(ok.status).toBe(200);
    expect(calls).toHaveLength(1);
    await get();
    expect(calls).toHaveLength(1);
  });

  describe('cache bounds', () => {
    const load = (token: string, q = '') =>
      get(q ? `?q=${encodeURIComponent(q)}` : '', token);
    const requests = async (fn: () => unknown) => {
      const before = calls.length;
      await fn();
      return calls.length - before;
    };
    afterEach(() => vi.useRealTimers());

    it("keeps one token's query churn within its own cap", async () => {
      stubGithub({ scope: sample, matches: [sample[0]] });
      await load('victim');
      for (let i = 0; i < 40; i++) await load('noisy', `churn${i}`);
      // victim: scope; noisy: its scope + the newest INBOX_CACHE_PER_TOKEN_MAX
      expect(inboxCacheSize()).toBe(1 + 1 + INBOX_CACHE_PER_TOKEN_MAX);
      // the other caller's entry survived the churn
      expect(await requests(() => load('victim'))).toBe(0);
      // the noisy token's most recent queries are still warm, older ones are
      // one lightweight search, and its scope was never re-read
      expect(await requests(() => load('noisy', 'churn39'))).toBe(0);
      const before = calls.length;
      expect(await requests(() => load('noisy', 'churn0'))).toBe(1);
      expect(calls[before].matchOnly).toBe(true);
      expect(await requests(() => load('noisy'))).toBe(0);
    });

    it('bounds the whole cache across many tokens', async () => {
      stubGithub({ scope: sample });
      for (let i = 0; i < INBOX_CACHE_MAX + 50; i++) await load(`tok${i}`);
      expect(inboxCacheSize()).toBe(INBOX_CACHE_MAX);
      // oldest tokens went first, newest are warm
      expect(await requests(() => load(`tok${INBOX_CACHE_MAX + 49}`))).toBe(0);
      expect(await requests(() => load('tok0'))).toBe(1);
    });

    it('does not evict an unrelated entry when a key is overwritten at capacity', async () => {
      stubGithub({ scope: sample });
      // 40 tokens × (scope + 4 queries) fill the cache exactly
      const per = 4;
      const tokens = INBOX_CACHE_MAX / (1 + per);
      for (let t = 0; t < tokens; t++)
        for (let i = 0; i < per; i++) await load(`full${t}`, `q${i}`);
      expect(inboxCacheSize()).toBe(INBOX_CACHE_MAX);
      // two concurrent cold loads of the same new key: the second write
      // overwrites the first and must not push anything else out. The new
      // token takes two entries (scope + query), so exactly two old ones go.
      await Promise.all([load('fresh', 'x'), load('fresh', 'x')]);
      expect(inboxCacheSize()).toBe(INBOX_CACHE_MAX);
      // the oldest token lost its two oldest queries, nothing else changed
      expect(await requests(() => load('full0', 'q2'))).toBe(0);
      expect(await requests(() => load(`full${tokens - 1}`, 'q3'))).toBe(0);
      expect(await requests(() => load('full0', 'q0'))).toBe(1);
    });

    it('treats a read as recent use of its token at the global cap', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      stubGithub({ scope: sample });
      for (let i = 0; i < INBOX_CACHE_MAX; i++) await load(`tok${i}`);
      // the oldest token is read, never written again
      expect(await requests(() => load('tok0'))).toBe(0);
      await load('newcomer');
      expect(inboxCacheSize()).toBe(INBOX_CACHE_MAX);
      // check the survivor before loading the evicted token (which would
      // itself evict something)
      expect(await requests(() => load('tok0'))).toBe(0);
      expect(await requests(() => load('tok1'))).toBe(1);
    });

    it('expires entries after the TTL and serves warm ones before it', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      stubGithub({ scope: sample });
      await load('t');
      vi.advanceTimersByTime(INBOX_CACHE_TTL_MS - 1);
      expect(await requests(() => load('t'))).toBe(0);
      vi.advanceTimersByTime(2);
      expect(await requests(() => load('t'))).toBe(1);
      expect(inboxCacheSize()).toBe(1);
    });

    it('drops expired entries before evicting live ones at capacity', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      stubGithub({ scope: sample });
      for (let i = 0; i < INBOX_CACHE_MAX; i++) await load(`old${i}`);
      vi.advanceTimersByTime(INBOX_CACHE_TTL_MS + 1);
      await load('live1');
      await load('live2');
      expect(inboxCacheSize()).toBe(2);
    });
  });

  it('returns an empty inbox', async () => {
    stubGithub({ scope: [] });
    const body = (await (await get()).json()) as InboxFlatResponse;
    expect(body.items).toEqual([]);
    expect(body.counts.pending).toBe(0);
    expect(body.pagination.total_pages).toBe(0);
    expect(body.complete).toBe(true);
  });
});

describe("GET /inbox: the caller's own open PRs (LYT-109)", () => {
  const mine = (over: Partial<FakePR> & { number: number }): FakePR => ({
    repo: 'me/solo',
    author: 'me',
    ...over,
  });
  const keys = (body: InboxFlatResponse) =>
    body.items.map((i) => `${i.repository}#${i.number}`);
  const flatBody = async (qs = '', token = 't') =>
    (await (await get(qs, token)).json()) as InboxFlatResponse;
  /** Rewrite the stubbed GraphQL response before the route sees it. */
  const tamper = (fn: (data: Record<string, unknown>) => void) => {
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
      const b = await (await real(u, i)).json();
      fn(b.data);
      return json(b);
    });
  };
  afterEach(() => vi.useRealTimers());

  it('fills a solo inbox with no review requests, in the same one request', async () => {
    stubGithub({
      scope: [],
      authored: [
        mine({ number: 3, reviews: ['APPROVED'], comments: 1, threads: [2] }),
        mine({ number: 9, repo: 'me/other' }),
      ],
    });
    const body = await flatBody();
    expect(keys(body)).toEqual(['me/other#9', 'me/solo#3']);
    expect(body.items[1]).toEqual({
      repository: 'me/solo',
      number: 3,
      title: 'PR 3',
      html_url: 'https://github.com/me/solo/pull/3',
      author: 'me',
      statuses: ['approved'],
      comments: 3,
      additions: 1,
      deletions: 2,
      // nobody requested a review: no timestamp is made up
      requested_at: null,
    });
    expect(body.counts).toEqual({
      total: 2,
      // the caller's own PRs aren't reviews anyone asked them for
      pending: 0,
      status: { open: 1, changes_requested: 0, approved: 1 },
    });
    expect(body.repositories).toEqual([
      { name: 'me/other', count: 1 },
      { name: 'me/solo', count: 1 },
    ]);
    expect(body.pagination.total).toBe(2);
    expect(body.complete).toBe(true);
    // one GraphQL call with the caller's token, both scopes bounded and open
    expect(calls).toHaveLength(1);
    expect(calls[0].auth).toBe('Bearer t');
    const v = calls[0].variables;
    expect(v?.scope).toContain('review-requested:@me');
    expect(v?.scope).not.toContain('author:');
    expect(v?.authored).toBe(
      'is:pr is:open archived:false author:@me sort:updated-desc',
    );
    // drafts are not filtered out, as for review requests
    expect(v?.authored).not.toMatch(/draft/);
    expect(calls[0].query).toMatch(
      new RegExp(
        `authored: search\\(query: \\$authored, type: ISSUE, first: ${MAX_CANDIDATES}\\)`,
      ),
    );
    // the authored search reads no request events
    const authoredPart = calls[0].query.split('authored: search')[1] ?? '';
    expect(authoredPart.split('matched:')[0]).not.toMatch(/timelineItems/);
  });

  it("gives the caller's own PRs the same statuses, comments and filters as review requests", async () => {
    stubGithub({
      scope: [],
      authored: [
        mine({ number: 1 }), // waiting on review
        mine({ number: 2, reviews: ['CHANGES_REQUESTED'], threads: [3] }),
        mine({ number: 3, reviews: ['APPROVED', 'CHANGES_REQUESTED'] }),
        // only commented on: still open, with its comments counted
        mine({ number: 4, comments: 2, threads: [1, 1] }),
      ],
    });
    const body = await flatBody();
    const byNum = Object.fromEntries(
      body.items.map((i) => [i.number, [i.statuses, i.comments]]),
    );
    expect(byNum).toEqual({
      1: [['open'], 0],
      2: [['changes_requested'], 3],
      3: [['changes_requested', 'approved'], 0],
      4: [['open'], 4],
    });
    expect(body.counts.status).toEqual({
      open: 2,
      changes_requested: 2,
      approved: 1,
    });
    expect(keys(await flatBody('?status=changes_requested'))).toEqual([
      'me/solo#3',
      'me/solo#2',
    ]);
  });

  it("orders the caller's own PRs with review requests by the same rules, as ordinary items", async () => {
    stubGithub({
      scope: sample,
      authored: [mine({ number: 5, repo: 'a/first' }), mine({ number: 6 })],
    });
    const body = await flatBody();
    // dated requests first; then every null `requested_at` (o/b#4 is a review
    // request with no known time) by repository, then number
    expect(keys(body)).toEqual([
      'o/a#3',
      'o/a#1',
      'o/b#2',
      'a/first#5',
      'me/solo#6',
      'o/b#4',
    ]);
    // same item shape for every row: no source discriminator
    const shape = Object.keys(body.items[0]).sort();
    for (const it of body.items) expect(Object.keys(it).sort()).toEqual(shape);
    expect(shape).not.toContain('sources');
    expect(shape).not.toContain('reviewRequested');
    expect(body.counts).toEqual({
      total: 6,
      pending: 4,
      status: { open: 4, changes_requested: 1, approved: 2 },
    });
    expect(body.repositories.map((r) => r.name)).toEqual([
      'a/first',
      'me/solo',
      'o/a',
      'o/b',
    ]);
  });

  it('deduplicates an overlap, keeping the review request metadata and place', async () => {
    stubGithub({
      scope: sample,
      // same PR, spelled differently, with different metadata
      authored: [mine({ repo: 'O/B', number: 2, title: 'other', reviews: [] })],
    });
    const body = await flatBody();
    expect(keys(body)).toEqual(['o/a#3', 'o/a#1', 'o/b#2', 'o/b#4']);
    expect(body.items[2]).toMatchObject({
      repository: 'o/b',
      title: 'PR 2',
      statuses: ['approved'],
      requested_at: '2026-02-01T00:00:00Z',
    });
    expect(body.counts).toMatchObject({ total: 4, pending: 4 });
    expect(body.counts.status.approved).toBe(2);
    expect(body.repositories).toEqual([
      { name: 'o/a', count: 2 },
      { name: 'o/b', count: 2 },
    ]);
  });

  it("excludes closed, merged and other authors' hits, without flagging the inbox", async () => {
    stubGithub({
      scope: [],
      authored: [
        mine({ number: 1 }),
        mine({ number: 2, state: 'CLOSED' }),
        mine({ number: 3, state: 'MERGED' }),
        mine({ number: 4, author: 'bob' }),
        mine({ number: 5, author: 'ME' }), // logins are case-insensitive
      ],
    });
    const body = await flatBody();
    expect(keys(body)).toEqual(['me/solo#5', 'me/solo#1']);
    expect(body.counts).toMatchObject({ total: 2, pending: 0 });
    expect(body.complete).toBe(true);
  });

  it("doesn't add another author's PR that is in the review scope twice", async () => {
    stubGithub({
      scope: [sample[0]],
      authored: [{ ...sample[0], author: 'alice' }],
    });
    const body = await flatBody();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].requested_at).toBe('2026-03-01T00:00:00Z');
    expect(body.counts).toMatchObject({ total: 1, pending: 1 });
  });

  it('keeps the review-only inbox unchanged when the caller has no open PRs', async () => {
    stubGithub({ scope: sample });
    const body = await flatBody();
    expect(keys(body)).toEqual(['o/a#3', 'o/a#1', 'o/b#2', 'o/b#4']);
    expect(body.counts).toMatchObject({ total: 4, pending: 4 });
    expect(body.complete).toBe(true);
  });

  it('is an empty inbox with neither review requests nor open PRs', async () => {
    stubGithub({ scope: [], authored: [] });
    const body = await flatBody();
    expect(body.items).toEqual([]);
    expect(body.counts).toEqual({
      total: 0,
      pending: 0,
      status: { open: 0, changes_requested: 0, approved: 0 },
    });
    expect(body.pagination).toMatchObject({ total: 0, total_pages: 0 });
    expect(body.complete).toBe(true);
  });

  it('filters, paginates and groups across both sources', async () => {
    stubGithub({
      scope: sample,
      authored: [
        mine({ repo: 'o/a', number: 8, reviews: ['APPROVED'] }),
        mine({ repo: 'o/b', number: 9 }),
      ],
      matches: [sample[0]],
      authoredMatches: [{ repo: 'o/b', number: 9 }],
    });
    const by = async (qs: string) => keys(await flatBody(qs));
    expect(await by('?status=approved')).toEqual(['o/a#3', 'o/b#2', 'o/a#8']);
    expect(await by('?repo=o/b')).toEqual(['o/b#2', 'o/b#9', 'o/b#4']);
    // q narrows each source with its own scoped search
    const q = await flatBody('?q=foo');
    expect(keys(q)).toEqual(['o/a#1', 'o/b#9']);
    expect(q.counts.total).toBe(6);
    expect(q.pagination.total).toBe(2);
    // pages are cut from the whole order, then grouped
    const p2 = (await (
      await get('?group_by=repository&per_page=4&page=2')
    ).json()) as InboxGroupedResponse;
    expect(
      p2.groups.map((g) => [g.repository, g.items.map((i) => i.number)]),
    ).toEqual([['o/b', [9, 4]]]);
    expect(p2.pagination).toMatchObject({ total: 6, total_pages: 2 });
  });

  it('scopes the q searches to each source, cold and warm, and never widens', async () => {
    const hits = (match: string): FakePR[] =>
      match.includes('author:@me')
        ? // authored + q: one of mine, one outside the candidates
          [
            { repo: 'me/solo', number: 1 },
            { repo: 'x/elsewhere', number: 77 },
          ]
        : [sample[1], { repo: 'x/outside', number: 99 }];
    stubGithub({
      scope: sample,
      authored: [mine({ number: 1 })],
      matchFn: hits,
    });
    const cold = await flatBody('?q=cold');
    expect(keys(cold)).toEqual(['o/b#2', 'me/solo#1']);
    expect(calls[0].variables).toMatchObject({
      match: expect.stringMatching(/review-requested:@me .* cold$/),
      authoredMatch: expect.stringMatching(
        /^is:pr is:open archived:false author:@me .* cold$/,
      ),
      hasMatch: true,
    });
    const warm = await flatBody('?q=warm');
    expect(keys(warm)).toEqual(['o/b#2', 'me/solo#1']);
    expect(calls).toHaveLength(2);
    expect(calls[1].matchOnly).toBe(true);
    expect(calls[1].query).toMatch(/matchedAuthored: search\(/);
    expect(calls[1].variables).toEqual({
      match: expect.stringMatching(/review-requested:@me .* warm$/),
      authoredMatch: expect.stringMatching(/author:@me .* warm$/),
    });
  });

  it('marks a partial authored q search incomplete', async () => {
    stubGithub({
      scope: sample,
      authored: [mine({ number: 1 })],
      authoredMatches: [mine({ number: 1 })],
      authoredMatchCount: 900,
    });
    expect((await flatBody('?q=foo')).complete).toBe(false);
  });

  describe('partial and failed reads', () => {
    it('is incomplete past what the own-PR search read', async () => {
      stubGithub({
        scope: [],
        authored: [mine({ number: 1 })],
        authoredCount: 80,
      });
      const body = await flatBody();
      expect(body.items).toHaveLength(1);
      expect(body.complete).toBe(false);
    });

    it('drops an authored PR GitHub could not return, and does not cache that', async () => {
      stubGithub({
        scope: [sample[0]],
        authored: [mine({ number: 1 }), mine({ number: 2 })],
        errors: [{ type: 'FORBIDDEN', message: 'SAML enforcement' }],
      });
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
        const b = await (await real(u, i)).json();
        b.data.authored.nodes[0] = null;
        return json(b);
      });
      const body = await flatBody();
      expect(keys(body)).toEqual(['o/a#1', 'me/solo#2']);
      expect(body.complete).toBe(false);
      stubGithub({ scope: [sample[0]], authored: [mine({ number: 1 })] });
      expect(keys(await flatBody())).toEqual(['o/a#1', 'me/solo#1']);
    });

    it('marks incomplete when an authored PR has more reviewers than read', async () => {
      stubGithub({
        scope: [],
        authored: [mine({ number: 1, reviews: ['APPROVED'] })],
      });
      tamper((d) => {
        (
          d.authored as {
            nodes: { latestOpinionatedReviews: { totalCount: number } }[];
          }
        ).nodes[0].latestOpinionatedReviews.totalCount = 500;
      });
      expect((await flatBody()).complete).toBe(false);
    });

    it('keeps the review requests when only the authored search failed', async () => {
      stubGithub({
        scope: sample,
        noAuthored: true,
        errors: [{ type: 'INTERNAL', message: 'authored timed out' }],
      });
      const body = await flatBody();
      expect(body.items).toHaveLength(4);
      expect(body.complete).toBe(false);
    });

    it('fails rather than look complete when the authored search is missing without errors', async () => {
      stubGithub({ scope: sample, noAuthored: true });
      expect((await get()).status).toBe(502);
    });

    it('fails a missing authored q search without errors', async () => {
      stubGithub({ scope: sample, matches: [sample[0]] });
      tamper((d) => {
        delete d.matchedAuthored;
      });
      expect((await get('?q=foo')).status).toBe(502);
    });

    it('maps upstream failures the same way', async () => {
      stubGithub({ scope: [], authored: [mine({ number: 1 })], status: 403 });
      expect((await get()).status).toBe(403);
      stubGithub({
        scope: [],
        authored: [mine({ number: 1 })],
        noData: true,
        errors: [{ message: 'x' }],
      });
      expect((await get()).status).toBe(502);
    });
  });

  describe('refresh', () => {
    it('revalidates inside the cache TTL: new PRs appear, closed and merged ones go', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      stubGithub({
        scope: [sample[0]],
        authored: [mine({ number: 1 }), mine({ number: 2 })],
      });
      expect(keys(await flatBody())).toEqual([
        'o/a#1',
        'me/solo#2',
        'me/solo#1',
      ]);
      // moments later: #1 merged, #2 closed (the index may still list it), #3 opened
      vi.advanceTimersByTime(5_000);
      stubGithub({
        scope: [sample[0]],
        authored: [mine({ number: 2, state: 'CLOSED' }), mine({ number: 3 })],
      });
      calls = [];
      // an ordinary load is still served from the cache
      expect(keys(await flatBody())).toEqual([
        'o/a#1',
        'me/solo#2',
        'me/solo#1',
      ]);
      expect(calls).toHaveLength(0);
      const fresh = await flatBody('?refresh=1');
      expect(calls).toHaveLength(1);
      expect(calls[0].matchOnly).toBe(false);
      expect(keys(fresh)).toEqual(['o/a#1', 'me/solo#3']);
      expect(fresh.counts).toMatchObject({ total: 2, pending: 1 });
      // the fresh read is what later ordinary loads get
      expect(keys(await flatBody())).toEqual(['o/a#1', 'me/solo#3']);
      expect(calls).toHaveLength(1);
    });

    it('revalidates with a q in one request and drops older matches', async () => {
      stubGithub({
        scope: sample,
        authored: [mine({ number: 1 })],
        authoredMatches: [mine({ number: 1 })],
      });
      await flatBody('?q=foo');
      stubGithub({
        scope: sample,
        authored: [mine({ number: 4 })],
        authoredMatches: [mine({ number: 4 })],
      });
      calls = [];
      const fresh = await flatBody('?q=foo&refresh=1');
      expect(keys(fresh)).toEqual(['me/solo#4']);
      expect(calls).toHaveLength(1);
      expect(calls[0].variables?.hasMatch).toBe(true);
      expect(keys(await flatBody('?q=foo'))).toEqual(['me/solo#4']);
      expect(calls).toHaveLength(1);
    });

    it('does not cache a refresh read with errors', async () => {
      stubGithub({
        scope: [],
        authored: [mine({ number: 1 })],
        errors: [{ type: 'INTERNAL', message: 'x' }],
      });
      const first = await flatBody('?refresh=1');
      expect(first.complete).toBe(false);
      await flatBody();
      expect(calls).toHaveLength(2);
    });

    it.each(['0', 'true', ''])('400s on refresh=%j', async (v) => {
      stubGithub({ scope: sample });
      expect((await get(`?refresh=${v}`)).status).toBe(400);
      expect(calls).toHaveLength(0);
    });
  });
});
