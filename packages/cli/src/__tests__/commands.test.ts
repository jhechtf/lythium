import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createTempRepo,
  createUninitializedRepo,
  type RepoContext,
} from './helpers/repo.ts';

/** main ← feat-a ← feat-b ← feat-c, each adding its own file; ends on feat-a. */
function createThreeLevelStack(): RepoContext {
  const repo = createTempRepo();
  for (const name of ['a', 'b', 'c']) {
    writeFileSync(join(repo.dir, `${name}.txt`), `${name}\n`);
    repo.git(`add ${name}.txt`);
    const created = repo.ly(['create', `feat-${name}`, '-m', `feat: ${name}`]);
    expect(created.status).toBe(0);
  }
  repo.git('checkout feat-a');
  return repo;
}

function writeStore(
  dir: string,
  branches: Record<string, { parent: string }>,
): void {
  writeFileSync(
    join(dir, '.git', 'ly', 'meta.json'),
    JSON.stringify({ trunk: 'main', branches }),
  );
}

/** Each branch holds exactly its own commit on top of its parent's tip. */
function expectAlignedStack({ git }: RepoContext): void {
  expect(git('log --format=%s feat-c')).toBe('feat: c\nfeat: b\nfeat: a\ninit');
  expect(git('rev-parse feat-b~1')).toBe(git('rev-parse feat-a'));
  expect(git('rev-parse feat-c~1')).toBe(git('rev-parse feat-b'));
}

describe('ly create', () => {
  it('creates a new stacked branch with --message', () => {
    const { ly, git } = createTempRepo();

    const result = ly([
      'create',
      'feat/my-feature',
      '--message',
      'feat: my feature',
    ]);

    expect(result.status).toBe(0);
    expect(git('branch --show-current')).toBe('feat/my-feature');
    expect(git('log -1 --format=%s')).toBe('feat: my feature');
  });

  it('stacks the new branch on top of the current branch', () => {
    const { ly, git } = createTempRepo();

    ly(['create', 'feat/a', '--message', 'feat: a']);
    ly(['create', 'feat/b', '--message', 'feat: b']);

    expect(git('branch --show-current')).toBe('feat/b');
    // feat/b is a child of feat/a
    expect(git('log --oneline -2')).toContain('feat: a');
  });

  it('exits 1 when Lythium is not initialized', () => {
    const { ly } = createUninitializedRepo();
    const result = ly(['create', 'feat/x', '--message', 'msg']);
    expect(result.status).toBe(1);
  });

  it('--no-sign bypasses a commit.gpgsign config that would otherwise fail', () => {
    const { ly, git } = createTempRepo();
    git('config commit.gpgsign true');
    git('config gpg.program does-not-exist-gpg');

    const failed = ly(['create', 'feat/a', '--message', 'feat: a']);
    expect(failed.status).not.toBe(0);
    // Failed commit rolls back: original branch restored, new branch removed
    expect(git('branch --show-current')).not.toBe('feat/a');
    expect(git('branch --list feat/a')).toBe('');

    const result = ly([
      'create',
      'feat/b',
      '--no-sign',
      '--message',
      'feat: b',
    ]);
    expect(result.status).toBe(0);
    expect(git('log -1 --format=%s')).toBe('feat: b');
  });
});

describe('ly modify', () => {
  it('--no-sign bypasses a commit.gpgsign config that would otherwise fail', () => {
    const { ly, git, dir } = createTempRepo();
    ly(['create', 'feat/a', '--message', 'feat: a']);
    writeFileSync(join(dir, 'file.txt'), 'content');
    git('add file.txt');

    git('config commit.gpgsign true');
    git('config gpg.program does-not-exist-gpg');

    const failed = ly(['modify']);
    expect(failed.status).not.toBe(0);

    const result = ly(['modify', '--no-sign']);
    expect(result.status).toBe(0);
    expect(git('show --stat -1')).toContain('file.txt');
  });

  it('restacks every descendant when the amend changes a file the branch added', () => {
    const repo = createThreeLevelStack();
    const { ly, git, dir } = repo;

    // Twice: the second amend relies on the state the first one left behind.
    for (const line of ['a2', 'a3']) {
      appendFileSync(join(dir, 'a.txt'), `${line}\n`);
      git('add a.txt');
      const result = ly(['modify']);
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
    }

    expect(git('branch --show-current')).toBe('feat-a');
    expectAlignedStack(repo);
    expect(git('show feat-c:a.txt')).toBe('a\na2\na3');
  });

  it('stops in the rebase on a real conflict, and `ly restack` finishes the stack', () => {
    const repo = createThreeLevelStack();
    const { ly, git, dir } = repo;
    // feat-b now edits the same line of a.txt that feat-a is about to change.
    git('checkout feat-b');
    writeFileSync(join(dir, 'a.txt'), 'from b\n');
    git('add a.txt');
    expect(ly(['modify']).status).toBe(0);
    git('checkout feat-a');

    writeFileSync(join(dir, 'a.txt'), 'from a\n');
    git('add a.txt');
    const result = ly(['modify']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Conflict while restacking feat-b');
    expect(result.stderr).toContain('git rebase --continue');
    expect(result.stderr).toContain('git checkout feat-a && ly restack');
    expect(existsSync(join(dir, '.git', 'rebase-merge'))).toBe(true);

    writeFileSync(join(dir, 'a.txt'), 'resolved\n');
    git('add a.txt');
    git('-c core.editor=true rebase --continue');
    git('checkout feat-a');
    expect(ly(['restack']).status).toBe(0);

    expectAlignedStack(repo);
    expect(git('show feat-c:a.txt')).toBe('resolved');
  });
});

describe('ly restack', () => {
  it('restacks descendants after a manual `git commit --amend`', () => {
    const repo = createThreeLevelStack();
    const { ly, git, dir } = repo;
    appendFileSync(join(dir, 'a.txt'), 'a2\n');
    git('commit -a --amend --no-edit');

    const result = ly(['restack']);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(git('branch --show-current')).toBe('feat-a');
    expectAlignedStack(repo);
    expect(git('show feat-c:a.txt')).toBe('a\na2');
  });

  it('keeps commits that were moved from the parent onto the child', () => {
    const { ly, git, dir } = createTempRepo();
    ly(['create', 'feat-a', '-m', 'feat: a']);
    ly(['create', 'feat-b', '-m', 'feat: b']);
    git('checkout feat-a');
    writeFileSync(join(dir, 'moved.txt'), 'moved\n');
    git('add moved.txt');
    git('commit -m moved');
    // Hand the commit to feat-b, then drop it from feat-a and diverge.
    git('checkout feat-b');
    git('rebase feat-a');
    git('checkout feat-a');
    git('reset --hard HEAD~1');
    git('commit --allow-empty -m "a again"');

    expect(ly(['restack']).status).toBe(0);

    expect(git('log --format=%s feat-b')).toBe(
      'feat: b\nmoved\na again\nfeat: a\ninit',
    );
  });

  it('handles branch names containing shell metacharacters', () => {
    const { ly, git, dir } = createTempRepo();
    git('branch "p&q"');
    git('checkout -b child');
    writeFileSync(join(dir, 'child.txt'), 'child\n');
    git('add child.txt');
    git('commit -m child');
    git('checkout "p&q"');
    writeFileSync(join(dir, 'parent.txt'), 'parent\n');
    git('add parent.txt');
    git('commit -m parent');
    writeStore(dir, {
      'p&q': { parent: 'main' },
      child: { parent: 'p&q' },
    });

    const result = ly(['restack']);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(git('log --format=%s child')).toBe('child\nparent\ninit');
  });
});

describe('ly sync', () => {
  it('restacks after a manual amend and an advanced trunk', () => {
    const repo = createThreeLevelStack();
    const { ly, git, dir } = repo;
    // A remote whose main is one commit ahead of the local one.
    git('init --bare .git/remote.git');
    git('remote add origin .git/remote.git');
    git('checkout -b ahead main');
    git('commit --allow-empty -m upstream');
    git('push origin ahead:main');
    git('checkout feat-a');
    appendFileSync(join(dir, 'a.txt'), 'a2\n');
    git('commit -a --amend --no-edit');

    const result = ly(['sync']);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(git('log --format=%s feat-c')).toBe(
      'feat: c\nfeat: b\nfeat: a\nupstream\ninit',
    );
    expect(git('show feat-c:a.txt')).toBe('a\na2');
  });
});

describe('ly log', () => {
  it('shows trunk and no-stacks message when no branches exist', () => {
    const { ly } = createTempRepo();

    const result = ly(['log']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('main');
    expect(result.stdout).toContain('no stacks');
  });

  it('shows created branches in the tree', () => {
    const { ly } = createTempRepo();

    const createResult = ly(['create', 'feat/a', '--message', 'feat: a']);
    expect(createResult.status).toBe(0);
    const result = ly(['log']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('feat/a');
  });

  it('--short shows lineage from trunk to current branch', () => {
    const { ly } = createTempRepo();

    ly(['create', 'feat/a', '--message', 'feat: a']);
    ly(['create', 'feat/b', '--message', 'feat: b']);
    const result = ly(['log', '--short']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('main');
    expect(result.stdout).toContain('feat/a');
    expect(result.stdout).toContain('feat/b');
  });

  it('exits 1 when Lythium is not initialized', () => {
    const { ly } = createUninitializedRepo();
    const result = ly(['log']);
    expect(result.status).toBe(1);
  });
});
