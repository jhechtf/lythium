import { execFileSync, execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export class GitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitError';
  }
}

/** A rebase stopped on conflicts and is still in progress in this worktree. */
export class RebaseConflictError extends GitError {
  readonly branch: string;
  readonly onto: string;

  constructor(branch: string, onto: string, message: string) {
    super(message);
    this.name = 'RebaseConflictError';
    this.branch = branch;
    this.onto = onto;
  }
}

let debugMode = false;

export function setDebug(value: boolean): void {
  debugMode = value;
}

function wrapGitError(e: unknown): never {
  const err = e as { stderr?: Buffer; message: string };
  throw new GitError(err.stderr?.toString().trim() || err.message);
}

function git(cmd: string): string {
  if (debugMode) {
    process.stderr.write(`[git] git ${cmd}\n`);
  }
  try {
    return execSync(`git ${cmd}`, {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch (e) {
    wrapGitError(e);
  }
}

/**
 * Run git with an explicit argument array, avoiding shell interpolation.
 * Use this whenever an argument is not a trusted, validated git ref.
 */
function gitArgs(args: string[]): string {
  if (debugMode) {
    process.stderr.write(`[git] git ${args.join(' ')}\n`);
  }
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch (e) {
    wrapGitError(e);
  }
}

export function isGitRepo(): boolean {
  try {
    git('rev-parse --git-dir');
    return true;
  } catch {
    return false;
  }
}

export function getRepoRoot(): string {
  return git('rev-parse --show-toplevel');
}

/** True when the current git directory is a bare repository (no working tree). */
export function isBareRepo(): boolean {
  try {
    return git('rev-parse --is-bare-repository') === 'true';
  } catch {
    return false;
  }
}

/**
 * Absolute path to the *shared* git directory. For a linked worktree this is the
 * main repo's `.git` (or the bare repo itself), not the worktree's private
 * `.git/worktrees/<name>` directory — so state stored here is visible from every
 * worktree attached to the same repo.
 */
export function gitCommonDir(): string {
  return git('rev-parse --path-format=absolute --git-common-dir');
}

export interface Worktree {
  /** Absolute path to the worktree's working directory. */
  path: string;
  /** Commit checked out here; absent for the bare entry. */
  head?: string;
  /** Short branch name checked out here; absent when detached or bare. */
  branch?: string;
  /** True for the repository's bare entry (it has no working tree). */
  bare: boolean;
  /** True when this worktree's HEAD is detached. */
  detached: boolean;
}

/** Every worktree attached to this repo, parsed from `git worktree list --porcelain`. */
export function listWorktrees(): Worktree[] {
  // `-z` NUL-delimits records/attributes so a worktree path containing a
  // newline can't be split into a bogus entry.
  const out = gitArgs(['worktree', 'list', '--porcelain', '-z']);
  const trees: Worktree[] = [];
  let current: Partial<Worktree> | null = null;

  const flush = () => {
    if (current?.path) {
      trees.push({
        path: current.path,
        head: current.head,
        branch: current.branch,
        bare: current.bare ?? false,
        detached: current.detached ?? false,
      });
    }
    current = null;
  };

  for (const line of out.split('\0')) {
    if (line.startsWith('worktree ')) {
      flush();
      current = { path: line.slice('worktree '.length) };
    } else if (!current) {
      // Attribute line with no preceding `worktree` line — ignore.
    } else if (line === 'bare') {
      current.bare = true;
    } else if (line === 'detached') {
      current.detached = true;
    } else if (line.startsWith('HEAD ')) {
      current.head = line.slice('HEAD '.length);
    } else if (line.startsWith('branch ')) {
      current.branch = line
        .slice('branch '.length)
        .replace(/^refs\/heads\//, '');
    }
  }
  flush();

  return trees;
}

export function currentBranch(): string {
  return git('rev-parse --abbrev-ref HEAD');
}

export function listLocalBranches(): string[] {
  // execFile (no shell): the `%(refname:short)` format string contains parens
  // that POSIX shells like dash choke on when this runs through `sh -c`.
  const out = gitArgs(['branch', '--format=%(refname:short)']);
  return out.split('\n').filter(Boolean);
}

export function commitHash(branch: string): string {
  return gitArgs(['rev-parse', '--verify', '--end-of-options', branch]);
}

export function createBranch(name: string, base: string): void {
  git(`checkout -b ${name} ${base}`);
}

export function checkout(branch: string): void {
  gitArgs(['checkout', branch]);
}

export function stageAll(): void {
  git('add -A');
}

export function hasStagedChanges(): boolean {
  try {
    git('diff --cached --quiet');
    return false;
  } catch {
    return true;
  }
}

export function hasWorkingChanges(): boolean {
  try {
    git('diff --quiet');
    return false;
  } catch {
    return true;
  }
}

export function commit(message: string, noSign = false): void {
  const sign = noSign ? ' --no-gpg-sign' : '';
  git(`commit${sign} -m ${JSON.stringify(message)}`);
}

export function commitEmpty(message: string, noSign = false): void {
  const sign = noSign ? ' --no-gpg-sign' : '';
  git(`commit --allow-empty${sign} -m ${JSON.stringify(message)}`);
}

export function amendCommit(message?: string, noSign = false): void {
  const sign = noSign ? ' --no-gpg-sign' : '';
  if (message) {
    git(`commit --amend${sign} -m ${JSON.stringify(message)}`);
  } else {
    git(`commit --amend${sign} --no-edit`);
  }
}

export function rebase(onto: string): void {
  git(`rebase ${onto}`);
}

function isRebaseInProgress(): boolean {
  return ['rebase-merge', 'rebase-apply'].some((dir) =>
    existsSync(gitArgs(['rev-parse', '--git-path', dir])),
  );
}

/** Rebase `branch` onto `onto`, replaying only commits after `upstream` if given. */
export function forceRebase(
  branch: string,
  onto: string,
  returnTo: string,
  upstream?: string,
): void {
  checkout(branch);
  try {
    // `--end-of-options`: a ref read from the store must not act as a flag
    // (`--exec=...` would run a command).
    gitArgs(
      upstream
        ? ['rebase', `--onto=${onto}`, '--end-of-options', upstream]
        : ['rebase', '--end-of-options', onto],
    );
  } catch (e) {
    // Leave the rebase stopped so the user can resolve it.
    if (isRebaseInProgress()) {
      throw new RebaseConflictError(branch, onto, (e as Error).message);
    }
    tryCheckout(returnTo);
    throw e;
  }
  tryCheckout(returnTo);
}

/** `ly sync` may have deleted the branch it started on, so this can fail. */
function tryCheckout(branch: string): void {
  try {
    checkout(branch);
  } catch {
    /* ignore */
  }
}

export function push(branch: string, force = false): void {
  const flag = force ? ' --force-with-lease' : '';
  git(`push origin ${branch}${flag}`);
}

export function fetch(): void {
  git('fetch origin --prune');
}

/**
 * Fast-forward the local trunk branch to match `origin/<trunk>`.
 *
 * `inWorktree` is the path of the worktree that has trunk checked out, when
 * that is not the current one. `git branch -f` refuses to move a branch another
 * worktree is using, so in the canonical bare layout (trunk lives in its own
 * worktree) the fast-forward has to be driven inside that worktree instead,
 * which also keeps its HEAD, index and files consistent with the moved ref.
 */
export function updateTrunk(trunk: string, inWorktree?: string): void {
  // Check `inWorktree` before `currentBranch()`: when sync runs from the bare
  // dir, `currentBranch()` still resolves to trunk (HEAD points at it) even
  // though there is no working tree here, so a plain `git merge` would fail.
  // A caller-supplied worktree path is authoritative — trunk really lives there.
  if (inWorktree) {
    gitArgs(['-C', inWorktree, 'merge', '--ff-only', `origin/${trunk}`]);
    return;
  }
  if (currentBranch() === trunk) {
    gitArgs(['merge', '--ff-only', `origin/${trunk}`]);
    return;
  }
  // Only fast-forward: refuse to move trunk backward over local-only commits.
  gitArgs(['merge-base', '--is-ancestor', trunk, `origin/${trunk}`]);
  gitArgs(['branch', '-f', trunk, `origin/${trunk}`]);
}

/** Best common ancestor of two refs, or undefined for unrelated histories. */
export function mergeBase(a: string, b: string): string | undefined {
  try {
    return gitArgs(['merge-base', a, b]);
  } catch {
    return undefined;
  }
}

export function isAncestor(ancestor: string, ref: string): boolean {
  try {
    gitArgs(['merge-base', '--is-ancestor', '--end-of-options', ancestor, ref]);
    return true;
  } catch {
    return false;
  }
}

export function isMergedInto(branch: string, target: string): boolean {
  return isAncestor(branch, target);
}

export function deleteBranch(branch: string, force = false): void {
  git(`branch ${force ? '-D' : '-d'} ${branch}`);
}

export function trackRemoteBranch(branch: string): void {
  // Names come from PR bodies (untrusted): no shell.
  gitArgs([
    'branch',
    '--track',
    '--end-of-options',
    branch,
    `origin/${branch}`,
  ]);
}

export function getRemoteUrl(): string {
  return git('remote get-url origin');
}

export function parseOwnerRepo(url: string): { owner: string; repo: string } {
  const match = url.match(/github\.com[/:]([^/]+)\/([^/.]+)(\.git)?/);
  if (!match) throw new GitError(`Cannot parse GitHub remote URL: ${url}`);
  return { owner: match[1], repo: match[2] };
}
