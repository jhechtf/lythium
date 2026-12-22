import type { ReviewGroup, ReviewThread } from '@lythium/api/types';
import { describe, expect, it } from 'vitest';
import {
  commentTarget,
  firstGroupToReview,
  groupEntries,
  groupStatus,
  nextGroupToReview,
  orderedGroups,
  placeThreads,
  sliceHunks,
  threadsForRows,
  unassignedEntries,
} from './guided.ts';
import { parsePatch } from './patch.ts';

const group = (id: number, position: number): ReviewGroup => ({
  id,
  name: `Group ${id}`,
  description: null,
  position,
  source: 'manual',
  createdBy: 1,
  files: [],
});

// Old lines 10-15, new lines 10-16: a change at 11, a deletion at 13 and two
// additions at 14-15.
const patch = [
  '@@ -10,6 +10,7 @@ function main() {',
  ' ten',
  '-eleven',
  '+ELEVEN',
  ' twelve',
  '-thirteen',
  ' fourteen',
  '+new fifteen',
  '+new sixteen',
  ' fifteen',
].join('\n');

const coords = (hunks: ReturnType<typeof sliceHunks>) =>
  hunks.flatMap((h) => h.rows.map((r) => [r.type, r.oldNumber, r.newNumber]));

const thread = (over: Partial<ReviewThread>): ReviewThread => ({
  id: 'PRRT_1',
  path: 'a.ts',
  side: 'RIGHT',
  line: 1,
  startSide: null,
  startLine: null,
  originalLine: 1,
  originalStartLine: null,
  subjectType: 'LINE',
  isOutdated: false,
  isResolved: false,
  viewerCanReply: true,
  diffHunk: null,
  pending: false,
  comments: [],
  ...over,
});

describe('group order', () => {
  it('follows the saved positions, not the response order', () => {
    const groups = [group(1, 2), group(2, 0), group(3, 1)];
    expect(orderedGroups(groups).map((g) => g.id)).toEqual([2, 3, 1]);
  });

  it('breaks position ties by id without reordering the input', () => {
    const groups = [group(3, 0), group(1, 1), group(2, 0)];
    expect(orderedGroups(groups).map((g) => g.id)).toEqual([2, 3, 1]);
    expect(groups.map((g) => g.id)).toEqual([3, 1, 2]);
  });

  it('starts at the first unreviewed group and moves to the next one', () => {
    const groups = [group(1, 0), group(2, 1), group(3, 2)];
    expect(firstGroupToReview(groups, [1])?.id).toBe(2);
    expect(firstGroupToReview(groups, [1, 2, 3])?.id).toBe(1);
    expect(nextGroupToReview(groups, 2, [1, 2])?.id).toBe(3);
    expect(nextGroupToReview(groups, 3, [2, 3])?.id).toBe(1);
    expect(nextGroupToReview(groups, 3, [1, 2, 3])).toBeNull();
  });

  it('marks the open group current and the rest by the reviewer', () => {
    expect(groupStatus(1, 1, [1])).toBe('current');
    expect(groupStatus(2, 1, [2])).toBe('reviewed');
    expect(groupStatus(3, 1, [2])).toBe('pending');
  });
});

describe('group entries', () => {
  const file = (filename: string) => ({
    filename,
    status: 'modified' as const,
    additions: 1,
    deletions: 0,
    changes: 1,
  });

  it('keeps the saved file order and every range of a file', () => {
    const entries = groupEntries(
      [
        { path: 'b.ts', startLine: null, endLine: null },
        { path: 'a.ts', startLine: 1, endLine: 4 },
        { path: 'a.ts', startLine: 9, endLine: 12 },
        { path: 'gone.ts', startLine: null, endLine: null },
      ],
      [file('a.ts'), file('b.ts')],
    );
    expect(entries.map((e) => [e.path, e.startLine, e.file?.filename])).toEqual(
      [
        ['b.ts', null, 'b.ts'],
        ['a.ts', 1, 'a.ts'],
        ['a.ts', 9, 'a.ts'],
        ['gone.ts', null, undefined],
      ],
    );
    expect(new Set(entries.map((e) => e.key)).size).toBe(4);
  });

  it('turns unassigned paths into whole-file entries', () => {
    const entries = unassignedEntries(['b.ts'], [file('a.ts'), file('b.ts')]);
    expect(entries).toMatchObject([
      { path: 'b.ts', startLine: null, endLine: null },
    ]);
  });
});

describe('sliceHunks', () => {
  const hunks = parsePatch(patch);

  it('keeps everything without a range', () => {
    expect(sliceHunks(hunks, null, null)).toEqual(hunks);
  });

  it('keeps the new-file lines in range with their old-side numbers', () => {
    const sliced = sliceHunks(hunks, 11, 12);
    expect(coords(sliced)).toEqual([
      ['removed', 11, null],
      ['added', null, 11],
      ['context', 12, 12],
    ]);
    expect(sliced[0].header).toBe('@@ -11,2 +11,2 @@ function main() {');
  });

  it('keeps a deletion with the new line after it', () => {
    expect(coords(sliceHunks(hunks, 13, 13))).toEqual([
      ['removed', 13, null],
      ['context', 14, 13],
    ]);
  });

  it('keeps only added lines in an added-only range', () => {
    const sliced = sliceHunks(hunks, 14, 15);
    expect(coords(sliced)).toEqual([
      ['added', null, 14],
      ['added', null, 15],
    ]);
    expect(sliced[0].header).toBe('@@ -0,0 +14,2 @@ function main() {');
  });

  it('drops hunks with nothing in range', () => {
    expect(sliceHunks(hunks, 100, 120)).toEqual([]);
    const two = parsePatch(`${patch}\n@@ -50 +51 @@\n-old\n+new`);
    expect(coords(sliceHunks(two, 51, 51))).toEqual([
      ['removed', 50, null],
      ['added', null, 51],
    ]);
  });

  it('places a deletion-only hunk after the line it follows', () => {
    const deletion = parsePatch('@@ -5,2 +4,0 @@\n-a\n-b');
    expect(coords(sliceHunks(deletion, 5, 5))).toHaveLength(2);
    expect(sliceHunks(deletion, 1, 4)).toEqual([]);
  });
});

describe('threads', () => {
  const rows = parsePatch(patch)[0].rows;

  it('comments on the old side of removed lines and the new side otherwise', () => {
    expect(commentTarget(rows[1])).toEqual({ side: 'LEFT', line: 11 });
    expect(commentTarget(rows[2])).toEqual({ side: 'RIGHT', line: 11 });
    expect(commentTarget(rows[0])).toEqual({ side: 'RIGHT', line: 10 });
  });

  it('places threads by side and line, outdated ones apart', () => {
    const placed = placeThreads([
      thread({ id: 'new11', side: 'RIGHT', line: 11 }),
      thread({ id: 'old11', side: 'LEFT', line: 11 }),
      thread({ id: 'old10', side: 'LEFT', line: 10 }),
      thread({ id: 'stale', isOutdated: true, line: null }),
    ]);
    expect(placed.other.map((t) => t.id)).toEqual(['stale']);
    const byRow = threadsForRows(placed, rows);
    expect(byRow.get(rows[0])?.map((t) => t.id)).toEqual(['old10']);
    expect(byRow.get(rows[1])?.map((t) => t.id)).toEqual(['old11']);
    expect(byRow.get(rows[2])?.map((t) => t.id)).toEqual(['new11']);
  });

  it('leaves threads outside a ranged card to other cards', () => {
    const placed = placeThreads([thread({ id: 'new16', line: 16 })]);
    const sliced = sliceHunks(parsePatch(patch), 11, 12);
    expect(threadsForRows(placed, sliced[0].rows).size).toBe(0);
  });
});
