import { cancel, intro, isCancel, outro, text } from '@clack/prompts';
import { program } from 'commander';
import pc from 'picocolors';
import {
  checkout,
  commit,
  commitEmpty,
  commitHash,
  createBranch,
  currentBranch,
  deleteBranch,
  hasStagedChanges,
  stageAll,
} from '../git.ts';
import { LyError, type LyStore, load, save } from '../store.ts';

program
  .command('create')
  .description('Create a new stacked branch on top of the current branch')
  .argument('[branch]', 'new branch name')
  .option('-a, --all', 'stage all working changes before creating')
  .option('-m, --message <msg>', 'commit message')
  .option('--no-sign', 'commit without signing')
  .action(
    async (
      branchArg: string | undefined,
      opts: { all?: boolean; message?: string; sign?: boolean },
    ) => {
      intro(pc.bold('ly create'));

      let store: LyStore;
      try {
        store = load();
      } catch (e) {
        cancel(e instanceof LyError ? e.message : String(e));
        process.exit(1);
      }

      if (opts.all) stageAll();

      const hasStagedNow = hasStagedChanges();

      if (!hasStagedNow && !branchArg && !opts.message) {
        cancel(
          'Nothing staged. Stage changes or use -a to stage all working changes.',
        );
        process.exit(1);
      }

      const parent = currentBranch();

      let branchName = branchArg;
      if (!branchName) {
        const input = await text({
          message: 'New branch name:',
          placeholder: 'feat/my-change',
          validate: (v) => (v?.trim() ? undefined : 'Branch name is required'),
        });
        if (isCancel(input)) {
          cancel();
          process.exit(0);
        }
        branchName = (input as string).trim();
      }

      if (store.branches[branchName]) {
        cancel(`Branch ${pc.bold(branchName)} is already tracked by Lythium.`);
        process.exit(1);
      }

      const isEmpty = !hasStagedNow;

      let message = opts.message;
      if (!message) {
        if (isEmpty) {
          // Default to the branch name so the user doesn't have to type anything
          message = branchName;
        } else {
          const input = await text({
            message: 'Commit message:',
            placeholder: `feat: ${branchName}`,
            validate: (v) =>
              v?.trim() ? undefined : 'Commit message is required',
          });
          if (isCancel(input)) {
            cancel();
            process.exit(0);
          }
          message = (input as string).trim();
        }
      }

      const noSign = opts.sign === false;

      createBranch(branchName, parent);
      try {
        if (isEmpty) {
          commitEmpty(message, noSign);
        } else {
          commit(message, noSign);
        }
      } catch (e) {
        // Roll back so a retry (e.g. with --no-sign) can reuse the branch name.
        // The new branch has no commits yet, so checking out the parent keeps
        // any staged changes intact.
        try {
          checkout(parent);
          deleteBranch(branchName, true);
        } catch {
          // Best effort; surface the original commit failure below.
        }
        cancel(e instanceof Error ? e.message : String(e));
        process.exit(1);
      }

      store.branches[branchName] = { parent, base: commitHash(parent) };
      save(store);

      outro(
        pc.green(`Created ${pc.bold(branchName)}`) +
          pc.dim(` stacked on ${parent}`),
      );
    },
  );
