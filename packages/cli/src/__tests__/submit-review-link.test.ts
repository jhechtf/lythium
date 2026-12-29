import { execFileSync, execSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTempRepo, isolatedEnv } from './helpers/repo.ts';

// `ly submit` end to end against a local GitHub stand-in (LY_GITHUB_API_URL)
// and a local bare remote, checking the review link it prints (LYT-107).

const CLI = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../dist/index.mjs',
);

interface FakePR {
  number: number;
  head: string;
  base: string;
}

const prs: FakePR[] = [];
let server: Server;
let apiUrl = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      const pr = (p: FakePR) => ({
        number: p.number,
        html_url: `https://github.com/acme/demo/pull/${p.number}`,
        body: '',
      });
      if (req.method === 'GET' && url.pathname === '/repos/acme/demo') {
        return json(200, { full_name: 'acme/demo' });
      }
      if (url.pathname === '/repos/acme/demo/pulls') {
        if (req.method === 'GET') {
          const head = url.searchParams.get('head')?.replace(/^acme:/, '');
          return json(200, prs.filter((p) => p.head === head).map(pr));
        }
        if (req.method === 'POST') {
          const input = JSON.parse(body) as { head: string; base: string };
          const created = { number: prs.length + 1, ...input };
          prs.push(created);
          return json(201, pr(created));
        }
      }
      if (
        req.method === 'PATCH' &&
        url.pathname.startsWith('/repos/acme/demo/pulls/')
      ) {
        return json(200, {});
      }
      json(404, { message: 'Not Found' });
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

/** Like the helper's `ly`, but async: the GitHub stand-in runs in this process. */
function lyAsync(
  cwd: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ status: number | null; out: string }> {
  return new Promise((done) => {
    const child = spawn('node', [CLI, ...args], { cwd, env });
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
    });
    child.stderr.on('data', (d) => {
      out += d;
    });
    child.on('close', (status) => done({ status, out }));
  });
}

function setup() {
  prs.length = 0;
  const { dir, ly, git } = createTempRepo();
  const env: NodeJS.ProcessEnv = {
    ...isolatedEnv(dir),
    LY_GITHUB_API_URL: apiUrl,
    LY_REVIEW_URL: '',
  };
  // A PAT login (the legacy key), so submit checks access with GET /repos.
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import Conf from 'conf'; new Conf({ projectName: 'lythium' }).set('githubToken', 'gho_test');",
    ],
    { cwd: import.meta.dirname, env, stdio: 'pipe' },
  );
  const remote = join(
    tmpdir(),
    `ly-remote-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  mkdirSync(remote, { recursive: true });
  execSync('git init --bare', { cwd: remote, stdio: 'pipe' });
  // Parsed as acme/demo; pushes go to the local bare repo.
  git('remote add origin https://github.com/acme/demo.git');
  git(`config remote.origin.pushurl "${remote.replace(/\\/g, '/')}"`);
  git('push origin main');
  return {
    ly,
    env,
    submit: (args: string[], extra: NodeJS.ProcessEnv = {}) =>
      lyAsync(dir, ['submit', ...args], { ...env, ...extra }),
  };
}

const link = (out: string) =>
  out.match(/Review in Lythium: (\S+)/)?.[1] ?? null;

describe('ly submit review link', () => {
  it('lands on the bottom of a new stack, then on the first PR added to it', async () => {
    const { ly, env, submit } = setup();
    ly(['create', 'feat/a', '--message', 'feat: a'], undefined, env);
    ly(['create', 'feat/b', '--message', 'feat: b'], undefined, env);

    const first = await submit(['--stack']);
    expect(first.status, first.out).toBe(0);
    expect(first.out).toContain('created PR #1');
    expect(first.out).toContain('created PR #2');
    expect(link(first.out)).toBe(
      'http://localhost:5173/pr/acme/demo/1?stack=1,2',
    );

    ly(['create', 'feat/c', '--message', 'feat: c'], undefined, env);
    const extended = await submit(['--stack']);
    expect(extended.status, extended.out).toBe(0);
    expect(extended.out).toContain('updated PR #1');
    expect(extended.out).toContain('created PR #3');
    expect(link(extended.out)).toBe(
      'http://localhost:5173/pr/acme/demo/3?stack=1,2,3',
    );

    // Nothing new: still a link, to the bottom, every PR reachable.
    const updateOnly = await submit(['--stack']);
    expect(updateOnly.status, updateOnly.out).toBe(0);
    expect(updateOnly.out).not.toContain('created PR');
    expect(link(updateOnly.out)).toBe(
      'http://localhost:5173/pr/acme/demo/1?stack=1,2,3',
    );

    // One branch: just that PR.
    const single = await submit([]);
    expect(single.status, single.out).toBe(0);
    expect(link(single.out)).toBe('http://localhost:5173/pr/acme/demo/3');
  });

  it('links a single new PR and takes the web origin from LY_REVIEW_URL', async () => {
    const { ly, env, submit } = setup();
    ly(['create', 'feat/a', '--message', 'feat: a'], undefined, env);
    const res = await submit([], {
      LY_REVIEW_URL: 'https://staging.lythium.tools',
    });
    expect(res.status, res.out).toBe(0);
    expect(link(res.out)).toBe('https://staging.lythium.tools/pr/acme/demo/1');
  });

  it('skips the link, not the submit, when LY_REVIEW_URL is not an origin', async () => {
    const { ly, env, submit } = setup();
    ly(['create', 'feat/a', '--message', 'feat: a'], undefined, env);
    const res = await submit(['--no-open'], {
      LY_REVIEW_URL: 'https://example.com/?token=secret',
    });
    expect(res.status, res.out).toBe(0);
    expect(link(res.out)).toBeNull();
    expect(res.out).toContain('LY_REVIEW_URL must be an http(s) origin');
    expect(res.out).not.toContain('secret');
    expect(res.out).toContain('Submitted 1 branch(es)');
  });
});
