import { describe, expect, it } from 'vitest';
import { parsePatch } from './patch.ts';
import { type SplitRow, splitHunk } from './split.ts';

/** `[left, right]` as `index:type:old/new:code`, or null for a blank. */
const shape = (rows: SplitRow[]) =>
  rows.map(({ left, right }) =>
    [left, right].map((cell) =>
      cell
        ? `${cell.index}:${cell.row.type}:${cell.row.oldNumber ?? '-'}/${cell.row.newNumber ?? '-'}:${cell.row.code}`
        : null,
    ),
  );

const split = (patch: string) =>
  parsePatch(patch).map((hunk) => shape(splitHunk(hunk)));

describe('splitHunk', () => {
  it('shows context on both sides and pairs a replacement', () => {
    expect(split('@@ -1,3 +1,3 @@\n a\n-b\n+B\n c')).toEqual([
      [
        ['0:context:1/1:a', '0:context:1/1:a'],
        ['1:removed:2/-:b', '2:added:-/2:B'],
        ['3:context:3/3:c', '3:context:3/3:c'],
      ],
    ]);
  });

  it('leaves blanks opposite the extra lines of an uneven run', () => {
    expect(split('@@ -1,3 +1,2 @@\n-a\n-b\n-c\n+A\n+B')).toEqual([
      [
        ['0:removed:1/-:a', '3:added:-/1:A'],
        ['1:removed:2/-:b', '4:added:-/2:B'],
        ['2:removed:3/-:c', null],
      ],
    ]);
    expect(split('@@ -1 +1,3 @@\n-a\n+A\n+B\n+C')).toEqual([
      [
        ['0:removed:1/-:a', '1:added:-/1:A'],
        [null, '2:added:-/2:B'],
        [null, '3:added:-/3:C'],
      ],
    ]);
  });

  it('puts add-only and delete-only hunks on one side', () => {
    expect(split('@@ -0,0 +1,2 @@\n+a\n+b')).toEqual([
      [
        [null, '0:added:-/1:a'],
        [null, '1:added:-/2:b'],
      ],
    ]);
    expect(split('@@ -1,2 +0,0 @@\n-a\n-b')).toEqual([
      [
        ['0:removed:1/-:a', null],
        ['1:removed:2/-:b', null],
      ],
    ]);
  });

  it('never pairs across a context row', () => {
    expect(split('@@ -1,3 +1,3 @@\n-a\n x\n+b\n y')).toEqual([
      [
        ['0:removed:1/-:a', null],
        ['1:context:2/1:x', '1:context:2/1:x'],
        [null, '2:added:-/2:b'],
        ['3:context:3/3:y', '3:context:3/3:y'],
      ],
    ]);
  });

  it('never pairs across hunks', () => {
    expect(split('@@ -1 +0,0 @@\n-a\n@@ -9,0 +9 @@\n+b')).toEqual([
      [['0:removed:1/-:a', null]],
      [[null, '0:added:-/9:b']],
    ]);
  });

  it('pairs interleaved changes in order within their run', () => {
    expect(split('@@ -1,2 +1,2 @@\n-a\n+A\n-b\n+B')).toEqual([
      [
        ['0:removed:1/-:a', '1:added:-/1:A'],
        ['2:removed:2/-:b', '3:added:-/2:B'],
      ],
    ]);
  });

  it('returns no rows for an empty hunk', () => {
    expect(splitHunk({ header: '@@ -1,0 +1,0 @@', rows: [] })).toEqual([]);
  });
});
