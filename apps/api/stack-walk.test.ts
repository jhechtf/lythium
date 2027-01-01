import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app.ts';
import type { StackDiffResponse } from './types.ts';

// The diff route's view of the stack walk (`stack-walk.ts`), which it shares
// with the stack summary route (`stack-summary.test.ts`).

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

const pr = (number: number, head: string, base: string) => ({
  number,
  title: `PR ${number}`,
  html_url: `https://github.com/o/r/pull/${number}`,
  head: { ref: head, sha: `head${number}`, label: `o:${head}` },
  base: { ref: base, sha: `base${number}`, label: `o:${base}` },
});

type PR = ReturnType<typeof pr>;

function stub(prs: PR[], opts: { failParentsOf?: string } = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input);
      calls.push(url.pathname + url.search);
      if (url.pathname.includes('/compare/')) {
        return json({ ahead_by: 1, behind_by: 0, total_commits: 1, files: [] });
      }
      const one = /\/pulls\/(\d+)$/.exec(url.pathname);
      if (one) {
        const found = prs.find((p) => p.number === Number(one[1]));
        return found ? json(found) : json({}, 404);
      }
      const head = url.searchParams.get('head')?.replace(/^o:/, '');
      if (head === opts.failParentsOf) return json({}, 500);
      return json(prs.filter((p) => p.head.ref === head));
    }),
  );
  return calls;
}

const diff = async (n: number) => {
  const res = await app.request(`/repos/github/o/r/pr/${n}/diff`, {
    headers: { Authorization: 'Bearer t' },
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as StackDiffResponse;
  return body.stack.map((s) => s.pr.number);
};

afterEach(() => vi.unstubAllGlobals());

describe('GET …/diff stack walk', () => {
  it('returns the parents and the PR, bottom to top, without children', async () => {
    stub([
      pr(1, 'a', 'main'),
      pr(2, 'b', 'a'),
      pr(3, 'c', 'b'),
      pr(4, 'd', 'c'),
    ]);
    expect(await diff(3)).toEqual([1, 2, 3]);
  });

  it('treats a failed parent lookup as the bottom of the stack', async () => {
    stub([pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'b')], {
      failParentsOf: 'a',
    });
    expect(await diff(3)).toEqual([2, 3]);
  });

  it('stops at 20 PRs', async () => {
    stub(
      Array.from({ length: 25 }, (_, i) =>
        pr(i + 1, `b${i + 1}`, i === 0 ? 'main' : `b${i}`),
      ),
    );
    const stack = await diff(25);
    expect(stack).toHaveLength(20);
    expect(stack[0]).toBe(6);
    expect(stack[19]).toBe(25);
  });
});
