/**
 * The submitted stack `ly submit` puts in the review link (`?stack=10,11,12`,
 * bottom to top), so the author can step through PRs above the one shown:
 * the diff API only walks down to parents (LYT-107). Navigation only: each
 * PR is still loaded with the viewer's own access.
 */

/**
 * More than any real stack; longer lists are ignored. `ly submit` cuts its
 * links to the same limit (`packages/cli/src/review-link.ts`).
 */
export const MAX_STACK_PRS = 50;

const PR_NUMBER = /^[1-9]\d{0,9}$/;

/**
 * The PR numbers in `value`, bottom to top, or null unless it is a list of
 * at least two distinct PR numbers that includes `current`.
 */
export function parseStackParam(
  value: string | null,
  current: number,
): number[] | null {
  if (!value) return null;
  const parts = value.split(',');
  if (parts.length < 2 || parts.length > MAX_STACK_PRS) return null;
  if (!parts.every((p) => PR_NUMBER.test(p))) return null;
  const numbers = parts.map(Number);
  if (new Set(numbers).size !== numbers.length) return null;
  return numbers.includes(current) ? numbers : null;
}

/** The page for PR `n`, keeping the stack when `n` is in it. */
export function prHref(
  owner: string,
  repo: string,
  n: number,
  stack: number[] | null,
): string {
  const path = `/pr/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${n}`;
  return stack?.includes(n) ? `${path}?stack=${stack.join(',')}` : path;
}
