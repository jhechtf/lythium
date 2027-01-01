import type { StackSummaryPR, StackSummaryResponse } from '@lythium/api/types';

/** A straight stack of `numbers`, bottom to top, for stories and tests. */
export function stackSummary(
  numbers: number[],
  selected: number,
  over: Record<number, Partial<StackSummaryPR>> = {},
): StackSummaryResponse {
  const at = numbers.indexOf(selected);
  return {
    stack: numbers.map((number, i) => ({
      number,
      title: `Change ${number}`,
      html_url: `https://github.com/acme/web/pull/${number}`,
      state: 'open',
      review_state: 'approved',
      checks_state: 'passed',
      additions: 64,
      deletions: 8,
      head_ref: `feat/${number}`,
      base_ref: i === 0 ? 'main' : `feat/${numbers[i - 1]}`,
      role: i < at ? 'base' : i === at ? 'selected' : 'child',
      parent: numbers[i - 1] ?? null,
      ...over[number],
    })),
    position: at + 1,
    size: numbers.length,
    truncated: false,
    blocking_parent: numbers[at - 1] ?? null,
    merge: { mergeable: true, blocked_by: [] },
  };
}
