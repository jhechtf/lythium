import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app.ts';
import type { GithubPRFull } from './pr-details.ts';
import { encodeRef, parseMergeRequest } from './pr-merge.ts';
import { parseStackFooter, resolveParent } from './stack-parent.ts';
import type {
  MergePRErrorResponse,
  MergePRResponse,
  PRDetailsResponse,
} from './types.ts';

const SHA = 'a'.repeat(40);
const MERGED_SHA = 'b'.repeat(40);

const repoRef = (owner: string, name: string, default_branch = 'main') => ({
  name,
  full_name: `${owner}/${name}`,
  default_branch,
  owner: { login: owner },
});

const pr = (over: Partial<GithubPRFull> = {}): GithubPRFull => ({
  number: 7,
  title: 'Add thing',
  body: null,
  html_url: 'https://github.com/o/r/pull/7',
  state: 'open',
  draft: false,
  merged: false,
  mergeable: true,
  mergeable_state: 'clean',
  user: { login: 'alice' },
  head: { ref: 'feat/b', sha: SHA, label: 'o:feat/b', repo: repoRef('o', 'r') },
  base: {
    ref: 'main',
    sha: '1'.repeat(40),
    label: 'o:main',
    repo: repoRef('o', 'r'),
  },
  labels: [],
  requested_reviewers: [],
  requested_teams: [],
  additions: 1,
  deletions: 1,
  changed_files: 1,
  commits: 1,
  ...over,
});

/** A stack footer as `ly submit` writes it (`buildStackSection`). */
const footer = (...lines: string[]) =>
  [
    'Description',
    '',
    '<!-- lythium-stack-start -->',
    '---',
    '*Stack — managed by [lythium](https://github.com/jhechtf/lythium):*',
    '',
    ...lines.map((l) => `- ${l}`),
    '<!-- lythium-stack-end -->',
  ].join('\n');
const prLine = (branch: string, n: number, current = false) => {
  const entry = `[${branch}](https://github.com/o/r/pull/${n}) (#${n})`;
  return current ? `**${entry} ← this PR**` : entry;
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

interface Call {
  method: string;
  path: string;
  search: string;
  body: unknown;
  auth: string | undefined;
}

/**
 * Stub GitHub. Routes are `METHOD /path` (exact pathname); a function value
 * gets the URL's search params. Anything else → 404.
 */
function stubGithub(
  routes: Record<string, Response | ((q: URLSearchParams) => Response)>,
) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      const method = init.method ?? 'GET';
      calls.push({
        method,
        path: u.pathname,
        search: u.search,
        body: init.body ? JSON.parse(init.body as string) : undefined,
        auth: (init.headers as Record<string, string>).Authorization,
      });
      const route = routes[`${method} ${u.pathname}`];
      if (!route) return json({ message: 'Not Found' }, 404);
      return typeof route === 'function'
        ? route(u.searchParams)
        : route.clone();
    }),
  );
  return calls;
}

/** The reads every merge makes, for a mergeable PR on trunk. */
const reads = (p: GithubPRFull = pr()) => ({
  'GET /repos/o/r/pulls/7': json(p),
  'GET /repos/o/r/pulls/7/reviews': json([
    { user: { login: 'bob' }, state: 'APPROVED', submitted_at: '1' },
  ]),
  [`GET /repos/o/r/commits/${p.head.sha}/check-runs`]: json({
    check_runs: [{ name: 'ci', status: 'completed', conclusion: 'success' }],
  }),
});

const merged = json({ merged: true, sha: MERGED_SHA, message: 'Merged' });

type Summary = { number: number; state?: string; merged_at?: string | null };

/**
 * `GET /pulls?head=…` answered per `state`, as GitHub filters it. A state
 * with no list answers 500, so a test fails if an unexpected lookup is made.
 */
const pullsByState =
  ({ open, closed }: { open?: Summary[]; closed?: Summary[] }) =>
  (q: URLSearchParams) => {
    const list =
      q.get('state') === 'open'
        ? open
        : q.get('state') === 'closed'
          ? closed
          : undefined;
    return list ? json(list) : json({ message: 'unexpected lookup' }, 500);
  };

const closedPRs = (from: number, count: number, merged_at: string | null) =>
  Array.from({ length: count }, (_, i) => ({
    number: from + i,
    state: 'closed',
    merged_at,
  }));

const post = (
  body: unknown,
  {
    path = '/repos/github/o/r/pr/7/merge',
    headers = { Authorization: 'Bearer t' } as Record<string, string>,
  } = {},
) =>
  app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET');

afterEach(() => vi.unstubAllGlobals());

describe('parseMergeRequest', () => {
  it('accepts each method and defaults delete_branch to false', () => {
    for (const method of ['merge', 'squash', 'rebase']) {
      expect(parseMergeRequest({ method })).toEqual({
        method,
        delete_branch: false,
      });
    }
    expect(
      parseMergeRequest({
        method: 'squash',
        delete_branch: true,
        sha: SHA.toUpperCase(),
      }),
    ).toEqual({ method: 'squash', delete_branch: true, sha: SHA });
  });

  it.each([
    [null],
    [[]],
    [{}],
    [{ method: 'fast-forward' }],
    [{ method: 'merge', delete_branch: 'yes' }],
    [{ method: 'merge', sha: 'abc' }],
  ])('rejects %j', (body) => {
    expect(() => parseMergeRequest(body)).toThrow();
  });
});

describe('encodeRef', () => {
  it('encodes each segment of a nested ref', () => {
    expect(encodeRef('feat/lyt-58/a b#c')).toBe('feat/lyt-58/a%20b%23c');
  });
  it.each(['', 'a//b', '../x', 'a/./b', 'a/'])('rejects %j', (ref) => {
    expect(encodeRef(ref)).toBeNull();
  });
});

describe('parseStackFooter', () => {
  it('returns null without a footer', () => {
    expect(parseStackFooter('just a body')).toBeNull();
    expect(parseStackFooter(null)).toBeNull();
  });

  it('keeps trunk, unsubmitted branches and descendants in order', () => {
    expect(
      parseStackFooter(
        footer(
          '`main` (trunk)',
          '`feat/a`',
          prLine('feat/b', 7, true),
          prLine('feat/c', 9),
        ),
      ),
    ).toEqual([
      { kind: 'trunk', branch: 'main', current: false },
      { kind: 'branch', branch: 'feat/a', current: false },
      { kind: 'pr', branch: 'feat/b', number: 7, current: true },
      { kind: 'pr', branch: 'feat/c', number: 9, current: false },
    ]);
  });

  it('reports an unreadable entry', () => {
    expect(parseStackFooter(footer('`main` (trunk)', 'garbage'))).toEqual({
      error: expect.stringContaining('garbage'),
    });
  });
});

describe('resolveParent', () => {
  const resolve = (p: GithubPRFull) => resolveParent(p, 't', '/repos/o/r', 'o');

  it('is none for a PR on the default branch, without a lookup', async () => {
    const calls = stubGithub({});
    expect(await resolve(pr())).toEqual({ kind: 'none' });
    expect(calls).toEqual([]);
  });

  it('finds an open parent from the live base without reading history', async () => {
    const calls = stubGithub({
      // A closed lookup would answer 500 and fail the test.
      'GET /repos/o/r/pulls': pullsByState({
        open: [{ number: 5, state: 'open' }],
      }),
    });
    const r = await resolve(pr({ base: { ...pr().base, ref: 'feat/a' } }));
    expect(r).toMatchObject({
      kind: 'unmerged',
      number: 5,
      blocker: { reason: 'blocked_by_parent', detail: '#5' },
    });
    // The parent's head is looked up in the base repository, open PRs only.
    expect(calls).toHaveLength(1);
    expect(calls[0].search).toContain('head=o:feat%2Fa');
    expect(calls[0].search).toContain('state=open');
  });

  it('blocks on every PR of a full open page', async () => {
    stubGithub({
      'GET /repos/o/r/pulls': pullsByState({
        open: Array.from({ length: 100 }, (_, i) => ({ number: 100 + i })),
      }),
    });
    const r = await resolve(pr({ base: { ...pr().base, ref: 'feat/a' } }));
    expect(r).toMatchObject({ kind: 'unmerged', number: 100 });
  });

  it('is none for a busy base with 100+ closed PRs, one merged', async () => {
    const calls = stubGithub({
      'GET /repos/o/r/pulls': pullsByState({
        open: [],
        closed: [
          ...closedPRs(100, 99, null),
          { number: 500, state: 'closed', merged_at: '2026-01-01T00:00:00Z' },
        ],
      }),
    });
    const r = await resolve(pr({ base: { ...pr().base, ref: 'develop' } }));
    expect(r).toEqual({ kind: 'none' });
    expect(
      calls.map((c) => new URLSearchParams(c.search).get('state')),
    ).toEqual(['open', 'closed']);
  });

  it('is unresolved for a full closed page with nothing merged', async () => {
    stubGithub({
      'GET /repos/o/r/pulls': pullsByState({
        open: [],
        closed: closedPRs(100, 100, null),
      }),
    });
    const r = await resolve(pr({ base: { ...pr().base, ref: 'develop' } }));
    expect(r).toMatchObject({
      kind: 'unresolved',
      blocker: {
        reason: 'parent_unresolved',
        detail: expect.stringContaining('too many'),
      },
    });
  });

  it('is unresolved when the live base only has closed-unmerged PRs', async () => {
    stubGithub({
      'GET /repos/o/r/pulls': pullsByState({
        open: [],
        closed: [{ number: 5, state: 'closed', merged_at: null }],
      }),
    });
    const r = await resolve(pr({ base: { ...pr().base, ref: 'feat/a' } }));
    expect(r).toMatchObject({
      kind: 'unresolved',
      blocker: { reason: 'parent_unresolved' },
    });
  });

  it('is none when the live base branch was merged', async () => {
    stubGithub({
      'GET /repos/o/r/pulls': pullsByState({
        open: [],
        closed: [
          { number: 5, state: 'closed', merged_at: '2026-01-01T00:00:00Z' },
        ],
      }),
    });
    const r = await resolve(pr({ base: { ...pr().base, ref: 'release/1.x' } }));
    expect(r).toEqual({ kind: 'none' });
  });

  it.each([
    ['the open lookup fails', pullsByState({})],
    ['the open lookup is not a list', () => json({ message: 'odd' })],
    ['the closed lookup fails', pullsByState({ open: [] })],
    [
      'the closed lookup is not a list',
      (q: URLSearchParams) =>
        q.get('state') === 'open' ? json([]) : json({ message: 'odd' }),
    ],
  ])('reports a failed lookup when %s', async (_, route) => {
    stubGithub({ 'GET /repos/o/r/pulls': route });
    const r = await resolve(pr({ base: { ...pr().base, ref: 'feat/a' } }));
    expect(r).toMatchObject({ kind: 'lookup_failed' });
  });

  describe('with a stack footer', () => {
    const stacked = (body: string, baseRef = 'feat/a') =>
      pr({ body, base: { ...pr().base, ref: baseRef } });

    it('blocks on an open parent named by the footer', async () => {
      stubGithub({
        'GET /repos/o/r/pulls/5': json({
          number: 5,
          state: 'open',
          merged: false,
          head: { ref: 'feat/a' },
        }),
      });
      const r = await resolve(
        stacked(
          footer(
            '`main` (trunk)',
            prLine('feat/a', 5),
            prLine('feat/b', 7, true),
          ),
        ),
      );
      expect(r).toMatchObject({ kind: 'unmerged', number: 5 });
    });

    it('blocks on a parent closed without merging', async () => {
      stubGithub({
        'GET /repos/o/r/pulls/5': json({
          number: 5,
          state: 'closed',
          merged: false,
          head: { ref: 'feat/a' },
        }),
      });
      const r = await resolve(
        stacked(
          footer(
            '`main` (trunk)',
            prLine('feat/a', 5),
            prLine('feat/b', 7, true),
          ),
        ),
      );
      expect(r).toMatchObject({
        kind: 'unmerged',
        number: 5,
        blocker: { detail: '#5 (closed without merging)' },
      });
    });

    it('flags a merged parent the PR still targets as stale_base', async () => {
      stubGithub({
        'GET /repos/o/r/pulls/5': json({
          number: 5,
          state: 'closed',
          merged: true,
          head: { ref: 'feat/a' },
        }),
      });
      const r = await resolve(
        stacked(
          footer(
            '`main` (trunk)',
            prLine('feat/a', 5),
            prLine('feat/b', 7, true),
          ),
        ),
      );
      expect(r).toMatchObject({
        kind: 'stale_base',
        blocker: { reason: 'stale_base' },
      });
    });

    it('accepts a merged parent after the PR was retargeted to trunk', async () => {
      const calls = stubGithub({
        'GET /repos/o/r/pulls/5': json({
          number: 5,
          state: 'closed',
          merged: true,
          head: { ref: 'feat/a' },
        }),
      });
      const r = await resolve(
        stacked(
          footer(
            '`main` (trunk)',
            prLine('feat/a', 5),
            prLine('feat/b', 7, true),
          ),
          'main',
        ),
      );
      expect(r).toEqual({ kind: 'none' });
      expect(calls.map((c) => c.path)).toEqual(['/repos/o/r/pulls/5']);
    });

    it('takes the immediate parent, not a grandparent or a child', async () => {
      const calls = stubGithub({
        'GET /repos/o/r/pulls/6': json({
          number: 6,
          state: 'open',
          head: { ref: 'feat/a2' },
        }),
      });
      const r = await resolve(
        stacked(
          footer(
            '`main` (trunk)',
            prLine('feat/a1', 5),
            prLine('feat/a2', 6),
            prLine('feat/b', 7, true),
            prLine('feat/c', 8),
          ),
          'feat/a2',
        ),
      );
      expect(r).toMatchObject({ kind: 'unmerged', number: 6 });
      expect(calls.map((c) => c.path)).toEqual(['/repos/o/r/pulls/6']);
    });

    it('blocks on an unsubmitted parent branch (no gap skipping)', async () => {
      stubGithub({
        'GET /repos/o/r/pulls': pullsByState({ open: [], closed: [] }),
      });
      const r = await resolve(
        stacked(
          footer(
            '`main` (trunk)',
            prLine('feat/0', 4),
            '`feat/a`',
            prLine('feat/b', 7, true),
          ),
        ),
      );
      expect(r).toMatchObject({
        kind: 'unmerged',
        number: null,
        blocker: {
          reason: 'blocked_by_parent',
          detail: '`feat/a` (not submitted)',
        },
      });
    });

    it('is none when the footer says trunk and the PR targets the default branch', async () => {
      const calls = stubGithub({});
      const r = await resolve(
        stacked(footer('`main` (trunk)', prLine('feat/b', 7, true)), 'main'),
      );
      expect(r).toEqual({ kind: 'none' });
      expect(calls).toEqual([]);
    });

    it('checks a footer trunk claim for a non-default base against GitHub', async () => {
      // A forged footer: `feat/a` labelled trunk while its PR #5 is open.
      const calls = stubGithub({
        'GET /repos/o/r/pulls': pullsByState({
          open: [{ number: 5, state: 'open' }],
        }),
      });
      const r = await resolve(
        stacked(footer('`feat/a` (trunk)', prLine('feat/b', 7, true))),
      );
      expect(r).toMatchObject({
        kind: 'unmerged',
        number: 5,
        blocker: { reason: 'blocked_by_parent', detail: '#5' },
      });
      expect(calls[0].search).toContain('head=o:feat%2Fa');
    });

    it.each([
      [
        'a trunk parent that disagrees with the base',
        footer('`main` (trunk)', prLine('feat/b', 7, true)),
        {},
      ],
      [
        'an unmerged parent the PR no longer targets (stale footer)',
        footer(
          '`main` (trunk)',
          prLine('feat/old', 5),
          prLine('feat/b', 7, true),
        ),
        {
          'GET /repos/o/r/pulls/5': json({
            number: 5,
            state: 'open',
            head: { ref: 'feat/old' },
          }),
        },
      ],
      [
        'a parent PR whose branch differs from the footer',
        footer(
          '`main` (trunk)',
          prLine('feat/a', 5),
          prLine('feat/b', 7, true),
        ),
        {
          'GET /repos/o/r/pulls/5': json({
            number: 5,
            state: 'open',
            head: { ref: 'other' },
          }),
        },
      ],
      [
        'a parent PR that does not exist',
        footer(
          '`main` (trunk)',
          prLine('feat/a', 5),
          prLine('feat/b', 7, true),
        ),
        {},
      ],
      [
        'a footer for another PR',
        footer('`main` (trunk)', prLine('feat/b', 9, true)),
        {},
      ],
      [
        'a footer with no current entry',
        footer('`main` (trunk)', prLine('feat/b', 7)),
        {},
      ],
      [
        'a footer with two current entries',
        footer(
          '`main` (trunk)',
          prLine('feat/a', 5, true),
          prLine('feat/b', 7, true),
        ),
        {},
      ],
    ])('is unresolved for %s', async (_, body, routes) => {
      stubGithub(routes as Record<string, Response>);
      const r = await resolve(stacked(body));
      expect(r).toMatchObject({
        kind: 'unresolved',
        blocker: { reason: 'parent_unresolved' },
      });
    });

    it('reports a failed parent lookup', async () => {
      stubGithub({ 'GET /repos/o/r/pulls/5': json({}, 502) });
      const r = await resolve(
        stacked(
          footer(
            '`main` (trunk)',
            prLine('feat/a', 5),
            prLine('feat/b', 7, true),
          ),
        ),
      );
      expect(r).toMatchObject({ kind: 'lookup_failed' });
    });
  });
});

describe('POST …/pr/:pr_number/merge', () => {
  it.each(['merge', 'squash', 'rebase'])(
    'merges with %s, pinned to the head sha, with the caller token',
    async (method) => {
      const calls = stubGithub({
        ...reads(),
        'PUT /repos/o/r/pulls/7/merge': merged,
      });
      const res = await post({ method });
      expect(res.status).toBe(200);
      expect((await res.json()) as MergePRResponse).toEqual({
        merged: true,
        sha: MERGED_SHA,
        method,
        head_sha: SHA,
        message: 'Merged',
        branch_deletion: {
          status: 'not_requested',
          repository: null,
          ref: null,
        },
      });
      expect(writes(calls)).toEqual([
        expect.objectContaining({
          method: 'PUT',
          path: '/repos/o/r/pulls/7/merge',
          body: { merge_method: method, sha: SHA },
        }),
      ]);
      expect(calls.every((c) => c.auth === 'Bearer t')).toBe(true);
    },
  );

  it('serves the source-less route as GitHub', async () => {
    const calls = stubGithub({
      ...reads(),
      'PUT /repos/o/r/pulls/7/merge': merged,
    });
    const res = await post(
      { method: 'squash' },
      { path: '/repos/o/r/pr/7/merge' },
    );
    expect(res.status).toBe(200);
    expect(writes(calls)).toHaveLength(1);
  });

  it('deletes the head branch after the merge, never before', async () => {
    const calls = stubGithub({
      ...reads(),
      'PUT /repos/o/r/pulls/7/merge': merged,
      'GET /repos/o/r/branches/feat/b': json({
        protected: false,
        commit: { sha: SHA },
      }),
      'DELETE /repos/o/r/git/refs/heads/feat/b': new Response(null, {
        status: 204,
      }),
    });
    const res = await post({ method: 'squash', delete_branch: true });
    expect(res.status).toBe(200);
    expect(((await res.json()) as MergePRResponse).branch_deletion).toEqual({
      status: 'deleted',
      repository: 'o/r',
      ref: 'feat/b',
    });
    expect(writes(calls).map((c) => `${c.method} ${c.path}`)).toEqual([
      'PUT /repos/o/r/pulls/7/merge',
      'DELETE /repos/o/r/git/refs/heads/feat/b',
    ]);
  });

  it('deletes a fork branch in the fork, encoding a nested ref', async () => {
    const p = pr({
      head: {
        ref: 'fix/a b',
        sha: SHA,
        label: 'f:fix/a b',
        repo: repoRef('f', 'r-fork'),
      },
    });
    const calls = stubGithub({
      ...reads(p),
      'PUT /repos/o/r/pulls/7/merge': merged,
      'GET /repos/f/r-fork/branches/fix/a%20b': json({ commit: { sha: SHA } }),
      'DELETE /repos/f/r-fork/git/refs/heads/fix/a%20b': new Response(null, {
        status: 204,
      }),
    });
    const res = await post({ method: 'merge', delete_branch: true });
    expect(((await res.json()) as MergePRResponse).branch_deletion).toEqual({
      status: 'deleted',
      repository: 'f/r-fork',
      ref: 'fix/a b',
    });
    expect(writes(calls).map((c) => c.path)).toEqual([
      '/repos/o/r/pulls/7/merge',
      '/repos/f/r-fork/git/refs/heads/fix/a%20b',
    ]);
  });

  it.each([
    [
      'a deleted fork',
      pr({ head: { ...pr().head, repo: null } }),
      {},
      { status: 'skipped', reason: 'head_repo_unavailable' },
    ],
    [
      "the head repo's default branch",
      pr({
        head: {
          ref: 'main',
          sha: SHA,
          label: 'f:main',
          repo: repoRef('f', 'r'),
        },
      }),
      {},
      { status: 'skipped', reason: 'default_branch' },
    ],
    [
      'a protected branch',
      pr(),
      {
        'GET /repos/o/r/branches/feat/b': json({
          protected: true,
          commit: { sha: SHA },
        }),
      },
      { status: 'skipped', reason: 'protected_branch' },
    ],
    [
      'a branch with commits past the merged head',
      pr(),
      {
        'GET /repos/o/r/branches/feat/b': json({
          commit: { sha: 'c'.repeat(40) },
        }),
      },
      { status: 'skipped', reason: 'branch_moved' },
    ],
    ['a branch that is already gone', pr(), {}, { status: 'already_deleted' }],
  ])('does not delete %s', async (_, p, routes, expected) => {
    const calls = stubGithub({
      ...reads(p),
      'PUT /repos/o/r/pulls/7/merge': merged,
      ...(routes as Record<string, Response>),
    });
    const res = await post({ method: 'merge', delete_branch: true });
    expect(res.status).toBe(200);
    expect(
      ((await res.json()) as MergePRResponse).branch_deletion,
    ).toMatchObject(expected);
    expect(writes(calls).filter((c) => c.method === 'DELETE')).toEqual([]);
  });

  it('reports a failed deletion as a successful merge', async () => {
    stubGithub({
      ...reads(),
      'PUT /repos/o/r/pulls/7/merge': merged,
      'GET /repos/o/r/branches/feat/b': json({ commit: { sha: SHA } }),
      'DELETE /repos/o/r/git/refs/heads/feat/b': json(
        { message: 'Resource not accessible by integration' },
        403,
      ),
    });
    const res = await post({ method: 'squash', delete_branch: true });
    expect(res.status).toBe(200);
    const out = (await res.json()) as MergePRResponse;
    expect(out.merged).toBe(true);
    expect(out.branch_deletion).toEqual({
      status: 'failed',
      repository: 'o/r',
      ref: 'feat/b',
      error: 'Resource not accessible by integration',
    });
  });

  describe('blocked (409, nothing written)', () => {
    const blocked = async (
      routes: Parameters<typeof stubGithub>[0],
      body: unknown = { method: 'squash', delete_branch: true },
    ) => {
      const calls = stubGithub(routes);
      const res = await post(body);
      expect(writes(calls)).toEqual([]);
      return { res, out: (await res.json()) as MergePRErrorResponse, calls };
    };

    it('by an open parent ("merge this stack base-first")', async () => {
      const p = pr({ base: { ...pr().base, ref: 'feat/a' } });
      const { res, out } = await blocked({
        ...reads(p),
        'GET /repos/o/r/pulls': pullsByState({
          open: [{ number: 5, state: 'open' }],
        }),
      });
      expect(res.status).toBe(409);
      expect(out).toEqual({
        error: 'Merge this stack base-first: the parent PR is not merged',
        code: 'blocked',
        blocked_by: [{ reason: 'blocked_by_parent', detail: '#5' }],
      });
    });

    it('by an open parent behind a forged trunk footer', async () => {
      const p = pr({
        body: footer('`feat/a` (trunk)', prLine('feat/b', 7, true)),
        base: { ...pr().base, ref: 'feat/a' },
      });
      const { res, out } = await blocked({
        ...reads(p),
        'GET /repos/o/r/pulls': pullsByState({
          open: [{ number: 5, state: 'open' }],
        }),
        'PUT /repos/o/r/pulls/7/merge': merged,
      });
      expect(res.status).toBe(409);
      expect(out).toMatchObject({
        code: 'blocked',
        blocked_by: [{ reason: 'blocked_by_parent', detail: '#5' }],
      });
    });

    it('by a parent closed without merging, named by the footer', async () => {
      const p = pr({
        body: footer(
          '`main` (trunk)',
          prLine('feat/a', 5),
          prLine('feat/b', 7, true),
        ),
        base: { ...pr().base, ref: 'feat/a' },
      });
      const { res, out } = await blocked({
        ...reads(p),
        'GET /repos/o/r/pulls/5': json({
          number: 5,
          state: 'closed',
          merged: false,
          head: { ref: 'feat/a' },
        }),
      });
      expect(res.status).toBe(409);
      expect(out.blocked_by).toEqual([
        { reason: 'blocked_by_parent', detail: '#5 (closed without merging)' },
      ]);
    });

    it('by stale stack metadata', async () => {
      const p = pr({
        body: footer(
          '`main` (trunk)',
          prLine('feat/old', 5),
          prLine('feat/b', 7, true),
        ),
        base: { ...pr().base, ref: 'feat/a' },
      });
      const { res, out } = await blocked({
        ...reads(p),
        'GET /repos/o/r/pulls/5': json({
          number: 5,
          state: 'open',
          head: { ref: 'feat/old' },
        }),
      });
      expect(res.status).toBe(409);
      expect(out.blocked_by?.[0]?.reason).toBe('parent_unresolved');
    });

    it('by failing checks and requested changes, as the details route reports', async () => {
      const routes = {
        ...reads(),
        'GET /repos/o/r/pulls/7/reviews': json([
          {
            user: { login: 'bob' },
            state: 'CHANGES_REQUESTED',
            submitted_at: '1',
          },
        ]),
        [`GET /repos/o/r/commits/${SHA}/check-runs`]: json({
          check_runs: [
            { name: 'test', status: 'completed', conclusion: 'failure' },
          ],
        }),
        'GET /repos/o/r/pulls/7/commits': json([
          { sha: SHA, commit: { message: 'x' } },
        ]),
      };
      const { res, out } = await blocked(routes);
      expect(res.status).toBe(409);
      expect(out.error).toBe('Checks must pass first');
      expect(out.blocked_by).toEqual([
        { reason: 'failing_checks', detail: 'test' },
        { reason: 'changes_requested', detail: 'bob' },
      ]);

      // Parity: the same reasons from the PR details route.
      stubGithub(routes);
      const details = (await (
        await app.request('/repos/github/o/r/pr/7', {
          headers: { Authorization: 'Bearer t' },
        })
      ).json()) as PRDetailsResponse;
      expect(details.merge.blocked_by).toEqual(out.blocked_by);
    });

    it('by pending reviews, drafts and closed PRs', async () => {
      const pending = await blocked(
        reads(pr({ requested_reviewers: [{ login: 'carol' }] })),
      );
      expect(pending.out.blocked_by).toEqual([
        { reason: 'pending_reviews', detail: 'carol' },
      ]);
      const draft = await blocked(reads(pr({ draft: true })));
      expect(draft.out.blocked_by?.[0]).toEqual({ reason: 'draft' });
      const closed = await blocked(
        reads(pr({ state: 'closed', merged: true })),
      );
      expect(closed.out.blocked_by).toEqual([
        { reason: 'closed', detail: 'merged' },
      ]);
    });

    it('when the head moved since the caller looked', async () => {
      const { res, out, calls } = await blocked(reads(), {
        method: 'merge',
        sha: 'c'.repeat(40),
      });
      expect(res.status).toBe(409);
      expect(out).toMatchObject({ code: 'stale_head', head_sha: SHA });
      // Checked before any further lookup.
      expect(calls.map((c) => c.path)).toEqual(['/repos/o/r/pulls/7']);
    });
  });

  it.each([
    ['the check runs', `GET /repos/o/r/commits/${SHA}/check-runs`, 403, 403],
    ['the reviews', 'GET /repos/o/r/pulls/7/reviews', 500, 502],
  ])(
    'fails closed when %s cannot be read',
    async (_, route, upstream, status) => {
      const calls = stubGithub({ ...reads(), [route]: json({}, upstream) });
      const res = await post({ method: 'merge' });
      expect(res.status).toBe(status);
      expect(writes(calls)).toEqual([]);
    },
  );

  it.each([
    ['the open lookup fails', pullsByState({})],
    ['the open lookup is not a list', () => json({ message: 'odd' })],
    ['the closed lookup fails', pullsByState({ open: [] })],
    [
      'the closed lookup is not a list',
      (q: URLSearchParams) =>
        q.get('state') === 'open' ? json([]) : json({ message: 'odd' }),
    ],
  ])('fails closed when %s', async (_, route) => {
    const p = pr({ base: { ...pr().base, ref: 'feat/a' } });
    const calls = stubGithub({
      ...reads(p),
      'GET /repos/o/r/pulls': route,
      'PUT /repos/o/r/pulls/7/merge': merged,
    });
    const res = await post({ method: 'merge' });
    expect(res.status).toBe(502);
    expect(writes(calls)).toEqual([]);
  });

  it('merges into a busy non-default base whose history shows a merge', async () => {
    const p = pr({ base: { ...pr().base, ref: 'develop' } });
    const calls = stubGithub({
      ...reads(p),
      'GET /repos/o/r/pulls': pullsByState({
        open: [],
        closed: [
          ...closedPRs(100, 99, null),
          { number: 500, state: 'closed', merged_at: '2026-01-01T00:00:00Z' },
        ],
      }),
      'PUT /repos/o/r/pulls/7/merge': merged,
    });
    const res = await post({ method: 'merge' });
    expect(res.status).toBe(200);
    expect(writes(calls).map((c) => c.path)).toEqual([
      '/repos/o/r/pulls/7/merge',
    ]);
  });

  it('merges a PR whose stacked parent is merged and which was retargeted', async () => {
    const p = pr({
      body: footer(
        '`main` (trunk)',
        prLine('feat/a', 5),
        prLine('feat/b', 7, true),
      ),
    });
    const calls = stubGithub({
      ...reads(p),
      'GET /repos/o/r/pulls/5': json({
        number: 5,
        state: 'closed',
        merged: true,
        head: { ref: 'feat/a' },
      }),
      'PUT /repos/o/r/pulls/7/merge': merged,
    });
    const res = await post({ method: 'rebase' });
    expect(res.status).toBe(200);
    // Only the selected PR is written.
    expect(writes(calls).map((c) => c.path)).toEqual([
      '/repos/o/r/pulls/7/merge',
    ]);
  });

  describe('GitHub refusals', () => {
    it.each([
      [405, 'rejected', 'Merge commits are not allowed on this repository.'],
      [422, 'rejected', 'Validation Failed'],
      [
        409,
        'stale_head',
        'Head branch was modified. Review and try the merge again.',
      ],
    ])('maps %i to 409 %s, without deleting', async (status, code, message) => {
      const calls = stubGithub({
        ...reads(),
        'PUT /repos/o/r/pulls/7/merge': json({ message }, status),
      });
      const res = await post({ method: 'merge', delete_branch: true });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code, error: message });
      expect(writes(calls).map((c) => c.method)).toEqual(['PUT']);
    });

    it('treats a 2xx with merged: false as not merged', async () => {
      const calls = stubGithub({
        ...reads(),
        'PUT /repos/o/r/pulls/7/merge': json({
          merged: false,
          message: 'nope',
        }),
      });
      const res = await post({ method: 'merge', delete_branch: true });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        code: 'rejected',
        error: 'nope',
      });
      expect(writes(calls).map((c) => c.method)).toEqual(['PUT']);
    });

    it('reports an unknown outcome on a timeout and does not retry', async () => {
      const calls: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit = {}) => {
          const method = init.method ?? 'GET';
          const path = new URL(url).pathname;
          calls.push(`${method} ${path}`);
          if (method === 'PUT') {
            throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
          }
          const route = (reads() as Record<string, Response>)[
            `${method} ${path}`
          ];
          return route ? route.clone() : json({}, 404);
        }),
      );
      const res = await post({ method: 'merge', delete_branch: true });
      expect(res.status).toBe(504);
      expect(await res.json()).toMatchObject({ code: 'outcome_unknown' });
      expect(calls.filter((c) => !c.startsWith('GET'))).toEqual([
        'PUT /repos/o/r/pulls/7/merge',
      ]);
    });

    it('passes through a permission error', async () => {
      stubGithub({
        ...reads(),
        'PUT /repos/o/r/pulls/7/merge': json({ message: 'denied' }, 403),
      });
      expect((await post({ method: 'merge' })).status).toBe(403);
    });
  });

  describe('request validation (before any GitHub call)', () => {
    it.each([
      ['no token', { method: 'merge' }, { headers: {} }, 401],
      [
        'an unsupported source',
        { method: 'merge' },
        { path: '/repos/gitlab/o/r/pr/7/merge' },
        400,
      ],
      [
        'a bad repo name',
        { method: 'merge' },
        { path: '/repos/github/o/..%2Fx/pr/7/merge' },
        400,
      ],
      [
        'a bad PR number',
        { method: 'merge' },
        { path: '/repos/o/r/pr/0/merge' },
        400,
      ],
      ['a bad method', { method: 'octopus' }, {}, 400],
      [
        'a non-boolean delete_branch',
        { method: 'merge', delete_branch: 1 },
        {},
        400,
      ],
      ['a non-JSON body', 'not json', {}, 400],
      [
        'an oversized body',
        { method: 'merge', pad: 'x'.repeat(1024 * 1024) },
        {},
        413,
      ],
    ])('rejects %s', async (_, body, opts, status) => {
      const calls = stubGithub({});
      const res = await post(body, opts as Parameters<typeof post>[1]);
      expect(res.status).toBe(status);
      expect(calls).toEqual([]);
    });
  });
});

describe('GET PR details with the shared parent resolver', () => {
  it('reports a parent closed without merging', async () => {
    const p = pr({
      body: footer(
        '`main` (trunk)',
        prLine('feat/a', 5),
        prLine('feat/b', 7, true),
      ),
      base: { ...pr().base, ref: 'feat/a' },
    });
    stubGithub({
      ...reads(p),
      'GET /repos/o/r/pulls/7/commits': json([
        { sha: SHA, commit: { message: 'x' } },
      ]),
      'GET /repos/o/r/pulls/5': json({
        number: 5,
        state: 'closed',
        merged: false,
        head: { ref: 'feat/a' },
      }),
    });
    const res = await app.request('/repos/github/o/r/pr/7', {
      headers: { Authorization: 'Bearer t' },
    });
    const body = (await res.json()) as PRDetailsResponse;
    expect(body.parent_pr).toBe(5);
    expect(body.merge.blocked_by).toEqual([
      { reason: 'blocked_by_parent', detail: '#5 (closed without merging)' },
    ]);
  });

  it('blocks an open parent behind a forged trunk footer', async () => {
    const p = pr({
      body: footer('`feat/a` (trunk)', prLine('feat/b', 7, true)),
      base: { ...pr().base, ref: 'feat/a' },
    });
    stubGithub({
      ...reads(p),
      'GET /repos/o/r/pulls/7/commits': json([
        { sha: SHA, commit: { message: 'x' } },
      ]),
      'GET /repos/o/r/pulls': pullsByState({
        open: [{ number: 5, state: 'open' }],
      }),
    });
    const res = await app.request('/repos/github/o/r/pr/7', {
      headers: { Authorization: 'Bearer t' },
    });
    const body = (await res.json()) as PRDetailsResponse;
    expect(body.parent_pr).toBe(5);
    expect(body.merge.blocked_by).toEqual([
      { reason: 'blocked_by_parent', detail: '#5' },
    ]);
  });

  it.each([
    ['the open lookup fails', pullsByState({})],
    ['the closed lookup fails', pullsByState({ open: [] })],
    [
      'the closed lookup is not a list',
      (q: URLSearchParams) =>
        q.get('state') === 'open' ? json([]) : json({ message: 'odd' }),
    ],
  ])('still degrades to no parent when %s', async (_, route) => {
    const p = pr({ base: { ...pr().base, ref: 'feat/a' } });
    stubGithub({
      ...reads(p),
      'GET /repos/o/r/pulls/7/commits': json([
        { sha: SHA, commit: { message: 'x' } },
      ]),
      'GET /repos/o/r/pulls': route,
    });
    const res = await app.request('/repos/github/o/r/pr/7', {
      headers: { Authorization: 'Bearer t' },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as PRDetailsResponse).parent_pr).toBeNull();
  });
});

describe('GET PR details description', () => {
  const details = async (p: GithubPRFull) => {
    stubGithub({
      ...reads(p),
      'GET /repos/o/r/pulls/7/commits': json([
        { sha: SHA, commit: { message: 'x' } },
      ]),
    });
    const res = await app.request('/repos/github/o/r/pr/7', {
      headers: { Authorization: 'Bearer t' },
    });
    return (await res.json()) as PRDetailsResponse;
  };

  it('asks GitHub for the rendered description and returns both forms', async () => {
    const out = await details(
      pr({ body: '**Why**', body_html: '<p><strong>Why</strong></p>' }),
    );
    expect(out.body).toBe('**Why**');
    expect(out.body_html).toBe('<p><strong>Why</strong></p>');
    const call = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => String(url).endsWith('/pulls/7'));
    expect(call?.[1]?.headers).toMatchObject({
      Accept: 'application/vnd.github.full+json',
    });
  });

  it.each([null, '', undefined])('is null for %j', async (body_html) => {
    expect((await details(pr({ body: null, body_html }))).body_html).toBeNull();
  });
});
