import type { DiffFile } from '@lythium/api/types';
import { describe, expect, it } from 'vitest';
import {
  buildFileTree,
  diffTotals,
  filesInTreeOrder,
  filterFiles,
  type TreeNode,
} from './fileTree.ts';

const file = (filename: string, extra: Partial<DiffFile> = {}): DiffFile => ({
  filename,
  status: 'modified',
  additions: 1,
  deletions: 2,
  changes: 3,
  ...extra,
});

/** `folder/` and `file` names, indented by depth. */
const outline = (nodes: TreeNode[], depth = 0): string[] =>
  nodes.flatMap((node) => [
    `${' '.repeat(depth)}${node.name}${node.type === 'folder' ? '/' : ''}`,
    ...(node.type === 'folder' ? outline(node.children, depth + 1) : []),
  ]);

describe('buildFileTree', () => {
  it('nests files, sharing folders, with folders before files', () => {
    const tree = buildFileTree([
      file('package.json'),
      file('src/index.ts'),
      file('src/api/routes/admin.ts'),
      file('src/api/auth.ts'),
      file('docs/a.md'),
    ]);
    expect(outline(tree)).toEqual([
      'docs/',
      ' a.md',
      'src/',
      ' api/',
      '  routes/',
      '   admin.ts',
      '  auth.ts',
      ' index.ts',
      'package.json',
    ]);
  });

  it('keeps folders with the same name apart by full path', () => {
    const tree = buildFileTree([file('a/lib/x.ts'), file('b/lib/y.ts')]);
    expect(outline(tree)).toEqual([
      'a/',
      ' lib/',
      '  x.ts',
      'b/',
      ' lib/',
      '  y.ts',
    ]);
  });

  it('lists files in the order the tree shows them', () => {
    const tree = buildFileTree([file('z.ts'), file('b/c.ts'), file('b/a.ts')]);
    expect(filesInTreeOrder(tree).map((f) => f.filename)).toEqual([
      'b/a.ts',
      'b/c.ts',
      'z.ts',
    ]);
  });
});

describe('filterFiles', () => {
  const files = [
    file('src/Auth.ts'),
    file('src/new.ts', { previous_filename: 'src/old.ts' }),
  ];

  it.each([
    ['', ['src/Auth.ts', 'src/new.ts']],
    ['  auth ', ['src/Auth.ts']],
    ['old', ['src/new.ts']],
    ['nope', []],
  ])('matches %j', (query, expected) => {
    expect(filterFiles(files, query).map((f) => f.filename)).toEqual(expected);
  });
});

describe('diffTotals', () => {
  it('sums every file', () => {
    expect(diffTotals([file('a'), file('b')])).toEqual({
      additions: 2,
      deletions: 4,
    });
    expect(diffTotals([])).toEqual({ additions: 0, deletions: 0 });
  });
});
