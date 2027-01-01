/**
 * Names a shell takes literally, unquoted. Anyone who can open a PR picks its
 * branch name, and git allows `$(…)`, `;` and quotes in one, so a name outside
 * this set must never reach the clipboard as part of a command.
 */
const PLAIN_BRANCH = /^[A-Za-z0-9_][A-Za-z0-9_./+-]*$/;

/** The command that opens a stack in the CLI, or null if it can't be pasted safely. */
export function checkoutCommand(branch: string): string | null {
  return PLAIN_BRANCH.test(branch) ? `ly checkout ${branch}` : null;
}
