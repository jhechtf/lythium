import { describe, expect, it } from 'vitest';
import { parsePatch } from './patch.ts';

const compact = (patch: string) =>
  parsePatch(patch).map((hunk) =>
    hunk.rows.map((r) => [r.type, r.oldNumber, r.newNumber, r.code]),
  );

describe('parsePatch', () => {
  it('returns no hunks for a missing or empty patch', () => {
    expect(parsePatch(undefined)).toEqual([]);
    expect(parsePatch('')).toEqual([]);
  });

  it('numbers context, removed and added lines in their own file', () => {
    expect(compact('@@ -18,3 +18,4 @@ setup()\n a\n-b\n+c\n+d\n e')).toEqual([
      [
        ['context', 18, 18, 'a'],
        ['removed', 19, null, 'b'],
        ['added', null, 19, 'c'],
        ['added', null, 20, 'd'],
        ['context', 20, 21, 'e'],
      ],
    ]);
  });

  it('restarts numbering at each hunk and keeps its header', () => {
    const hunks = parsePatch('@@ -1 +1 @@\n-a\n+b\n@@ -40,1 +40,1 @@ fn\n z');
    expect(hunks.map((h) => h.header)).toEqual([
      '@@ -1 +1 @@',
      '@@ -40,1 +40,1 @@ fn',
    ]);
    expect(hunks[1].rows).toEqual([
      { type: 'context', oldNumber: 40, newNumber: 40, code: 'z' },
    ]);
  });

  it('handles added and deleted files', () => {
    expect(compact('@@ -0,0 +1,2 @@\n+a\n+b')).toEqual([
      [
        ['added', null, 1, 'a'],
        ['added', null, 2, 'b'],
      ],
    ]);
    expect(compact('@@ -1,1 +0,0 @@\n-a')).toEqual([
      [['removed', 1, null, 'a']],
    ]);
  });

  it('ignores the no-newline marker wherever it appears', () => {
    const marker = '\\ No newline at end of file';
    expect(compact(`@@ -1 +1 @@\n-a\n${marker}\n+b\n${marker}`)).toEqual([
      [
        ['removed', 1, null, 'a'],
        ['added', null, 1, 'b'],
      ],
    ]);
  });

  it('keeps source lines that look like diff syntax', () => {
    expect(compact('@@ -1,2 +1,2 @@\n--- old\n+++ new\n @@ -9 +9 @@')).toEqual([
      [
        ['removed', 1, null, '-- old'],
        ['added', null, 1, '++ new'],
        ['context', 2, 2, '@@ -9 +9 @@'],
      ],
    ]);
  });

  it('preserves indentation and drops carriage returns', () => {
    expect(compact('@@ -1,2 +1,2 @@\n \tx\r\n \r')).toEqual([
      [
        ['context', 1, 1, '\tx'],
        ['context', 2, 2, ''],
      ],
    ]);
  });
});
