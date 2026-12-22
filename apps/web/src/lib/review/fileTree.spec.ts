import type { DiffFile } from '@lythium/api/types';
import { describe, expect, it } from 'vitest';
import {
  buildFileTree,
  diffTotals,
  filesInTreeOrder,
  filterFiles,
  pruneFileTree,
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

/** Each folder row's full path, top to bottom. */
const folderPaths = (nodes: TreeNode[]): string[] =>
  nodes.flatMap((node) =>
    node.type === 'folder' ? [node.path, ...folderPaths(node.children)] : [],
  );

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
    const tree = buildFileTree([
      file('a/lib/x.ts'),
      file('a/z.ts'),
      file('b/lib/y.ts'),
      file('b/w.ts'),
    ]);
    expect(outline(tree)).toEqual([
      'a/',
      ' lib/',
      '  x.ts',
      ' z.ts',
      'b/',
      ' lib/',
      '  y.ts',
      ' w.ts',
    ]);
    expect(folderPaths(tree)).toEqual(['a', 'a/lib', 'b', 'b/lib']);
  });

  it('shares a row between a folder and its only child folder', () => {
    const tree = buildFileTree([
      file('src/lib/components/componentA/componentA.svelte'),
      file('src/lib/server/something-for-componentA.remote.ts'),
    ]);
    expect(outline(tree)).toEqual([
      'src/lib/',
      ' components/componentA/',
      '  componentA.svelte',
      ' server/',
      '  something-for-componentA.remote.ts',
    ]);
    expect(folderPaths(tree)).toEqual([
      'src/lib',
      'src/lib/components/componentA',
      'src/lib/server',
    ]);
  });

  it('keeps a folder with a file beside its child folder on its own row', () => {
    const tree = buildFileTree([file('a/b/c/x.ts'), file('a/b/y.ts')]);
    expect(outline(tree)).toEqual(['a/b/', ' c/', '  x.ts', ' y.ts']);
  });

  it('leaves root files and branching root folders alone', () => {
    const tree = buildFileTree([
      file('README.md'),
      file('apps/web/a.ts'),
      file('apps/api/b.ts'),
      file('docs/guide/intro.md'),
    ]);
    expect(outline(tree)).toEqual([
      'apps/',
      ' api/',
      '  b.ts',
      ' web/',
      '  a.ts',
      'docs/guide/',
      ' intro.md',
      'README.md',
    ]);
  });

  it('keeps full file paths and the tree order', () => {
    const tree = buildFileTree([
      file('z.ts'),
      file('src/lib/server/b.ts'),
      file('src/lib/components/x/a.svelte'),
    ]);
    const files = filesInTreeOrder(tree).map((f) => f.filename);
    expect(files).toEqual([
      'src/lib/components/x/a.svelte',
      'src/lib/server/b.ts',
      'z.ts',
    ]);
    const fileRows = (nodes: TreeNode[]): [string, string][] =>
      nodes.flatMap((node) =>
        node.type === 'file'
          ? [[node.name, node.path] as [string, string]]
          : fileRows(node.children),
      );
    expect(fileRows(tree)).toEqual([
      ['a.svelte', 'src/lib/components/x/a.svelte'],
      ['b.ts', 'src/lib/server/b.ts'],
      ['z.ts', 'z.ts'],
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

describe('pruneFileTree', () => {
  const files = [
    file('src/lib/components/componentA/componentA.svelte'),
    file('src/lib/server/something-for-componentA.remote.ts'),
    file('README.md'),
  ];
  const tree = buildFileTree(files);

  it('drops the files left out and the folders they empty', () => {
    const pruned = pruneFileTree(tree, filterFiles(files, 'remote'));
    expect(outline(pruned)).toEqual([
      'src/lib/',
      ' server/',
      '  something-for-componentA.remote.ts',
    ]);
    // Not compacted again: the rows keep their paths.
    expect(folderPaths(pruned)).toEqual(['src/lib', 'src/lib/server']);
  });

  it('keeps the whole tree when every file is kept', () => {
    const pruned = pruneFileTree(tree, files);
    expect(outline(pruned)).toEqual(outline(tree));
    expect(filesInTreeOrder(pruned)).toEqual(filesInTreeOrder(tree));
  });

  it('empties when nothing is kept', () => {
    expect(pruneFileTree(tree, [])).toEqual([]);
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
