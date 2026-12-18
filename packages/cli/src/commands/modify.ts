import { outro } from '@clack/prompts';
import { program } from 'commander';
import pc from 'picocolors';
import {
  amendCommit,
  checkout,
  currentBranch,
  hasStagedChanges,
  stageAll,
} from '../git.ts';
import { recordBases, restackBranches } from '../restack.ts';
import { getAllDescendants } from '../stack.ts';
import { LyError, load, save } from '../store.ts';
import { assertBranchesAvailable } from '../worktree.ts';

program
  .command('modify')
  .description('Amend the current branch and automatically restack children')
  .option('-a, --all', 'stage all working changes')
  .option('-m, --message <msg>', 'new commit message (omit to keep current)')
  .option('--no-sign', 'commit without signing')
  .action(async (opts: { all?: boolean; message?: string; sign?: boolean }) => {
    try {
      const store = load();

      const branch = currentBranch();

      if (branch === store.trunk) {
        console.error(
          pc.red('Cannot modify trunk. Create a new branch with `ly create`.'),
        );
        process.exit(1);
      }

      if (!store.branches[branch]) {
        console.error(
          pc.red(
            `Branch ${pc.bold(branch)} is not tracked. Run \`ly track\` to add it.`,
          ),
        );
        process.exit(1);
      }

      // A descendant checked out in another worktree can't be rebased; bail
      // before amending so we don't leave the stack half-restacked.
      const descendants = getAllDescendants(store, branch);
      assertBranchesAvailable(descendants);

      if (opts.all) stageAll();

      if (!hasStagedChanges() && !opts.message) {
        console.error(
          pc.red('Nothing staged and no --message given. Nothing to amend.'),
        );
        process.exit(1);
      }

      recordBases(store, descendants);
      amendCommit(opts.message, opts.sign === false);

      if (descendants.length > 0) {
        console.log(pc.dim(`Restacking ${descendants.length} branch(es)...`));
        restackBranches(store, descendants, branch, 'ly restack');
        checkout(branch);
      }

      save(store);
      outro(
        pc.green(`Modified ${pc.bold(branch)}`) +
          (descendants.length > 0
            ? pc.dim(` · restacked ${descendants.length} branch(es)`)
            : ''),
      );
    } catch (e) {
      console.error(pc.red(e instanceof LyError ? e.message : String(e)));
      process.exit(1);
    }
  });
