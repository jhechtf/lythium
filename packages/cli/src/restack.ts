import pc from 'picocolors';
import {
  commitHash,
  forceRebase,
  isAncestor,
  mergeBase,
  RebaseConflictError,
} from './git.ts';
import { LyError, type LyStore, save } from './store.ts';

/** Record each aligned branch's parent tip. Call before rewriting any parent. */
export function recordBases(store: LyStore, branches: string[]): void {
  for (const branch of branches) {
    const meta = store.branches[branch];
    if (isAncestor(meta.parent, branch)) meta.base = commitHash(meta.parent);
  }
}

/** Where `branch`'s own commits start, or undefined if the merge base is right. */
function rebaseUpstream(store: LyStore, branch: string): string | undefined {
  const { parent, base } = store.branches[branch];
  // The branch may have been rebased outside `ly` since `base` was recorded.
  if (!base || !isAncestor(base, branch)) return undefined;
  const fork = mergeBase(parent, branch);
  // Only useful when it excludes more than the merge base would.
  if (fork && (fork === base || !isAncestor(fork, base))) return undefined;
  return base;
}

/**
 * Quote `value` as one POSIX shell word, so a printed command still works when
 * copied. Plain names are left as they are, to stay readable.
 */
export function shellQuote(value: string): string {
  if (/^[\w./@+,=:-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Rebase branches (parents first) onto their parents; saves even on failure. */
export function restackBranches(
  store: LyStore,
  branches: string[],
  returnTo: string,
  resumeCommand: string,
): void {
  try {
    for (const branch of branches) {
      const meta = store.branches[branch];
      console.log(pc.dim(`  ${branch} → ${meta.parent}`));
      forceRebase(branch, meta.parent, returnTo, rebaseUpstream(store, branch));
      meta.base = commitHash(meta.parent);
    }
  } catch (e) {
    if (!(e instanceof RebaseConflictError)) throw e;
    const back = `git checkout ${shellQuote(returnTo)}`;
    throw new LyError(
      [
        `Conflict while restacking ${e.branch} onto ${e.onto}. The rebase is still in progress.`,
        '',
        'To finish:',
        '  1. Resolve the conflicts and `git add` the files',
        '  2. git rebase --continue',
        `  3. ${back} && ${resumeCommand}`,
        '',
        `To leave ${e.branch} as it was: git rebase --abort && ${back}`,
        '',
        e.message,
      ].join('\n'),
    );
  } finally {
    save(store);
  }
}
