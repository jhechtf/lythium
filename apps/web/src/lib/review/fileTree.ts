import type { DiffFile } from '@lythium/api/types';

export type FileNode = {
  type: 'file';
  name: string;
  path: string;
  file: DiffFile;
};
export type FolderNode = {
  type: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
};
export type TreeNode = FileNode | FolderNode;

/** Nest changed files under their folders: folders first, then by name. */
export function buildFileTree(files: readonly DiffFile[]): TreeNode[] {
  const root: TreeNode[] = [];
  const folders = new Map<string, FolderNode>();

  for (const file of files) {
    const parts = file.filename.split('/');
    const name = parts.pop() as string;
    let siblings = root;
    let path = '';
    for (const part of parts) {
      path = path ? `${path}/${part}` : part;
      let folder = folders.get(path);
      if (!folder) {
        folder = { type: 'folder', name: part, path, children: [] };
        folders.set(path, folder);
        siblings.push(folder);
      }
      siblings = folder.children;
    }
    siblings.push({ type: 'file', name, path: file.filename, file });
  }

  sortNodes(root);
  return root;
}

function sortNodes(nodes: TreeNode[]): void {
  nodes.sort((a, b) =>
    a.type === b.type
      ? a.name.localeCompare(b.name, 'en')
      : a.type === 'folder'
        ? -1
        : 1,
  );
  for (const node of nodes) {
    if (node.type === 'folder') sortNodes(node.children);
  }
}

/** The tree's files from top to bottom, so diffs can be listed to match it. */
export function filesInTreeOrder(nodes: readonly TreeNode[]): DiffFile[] {
  return nodes.flatMap((node) =>
    node.type === 'file' ? [node.file] : filesInTreeOrder(node.children),
  );
}

/** Case-insensitive path filter; a renamed file also matches its old path. */
export function filterFiles(
  files: readonly DiffFile[],
  query: string,
): DiffFile[] {
  const needle = query.trim().toLowerCase();
  return files.filter(
    ({ filename, previous_filename }) =>
      filename.toLowerCase().includes(needle) ||
      previous_filename?.toLowerCase().includes(needle),
  );
}

export type DiffTotals = { additions: number; deletions: number };

export function diffTotals(files: readonly DiffFile[]): DiffTotals {
  const totals = { additions: 0, deletions: 0 };
  for (const file of files) {
    totals.additions += file.additions;
    totals.deletions += file.deletions;
  }
  return totals;
}
