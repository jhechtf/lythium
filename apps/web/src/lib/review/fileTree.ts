import type { DiffFile } from '@lythium/api/types';

export type FileNode = {
  type: 'file';
  name: string;
  path: string;
  file: DiffFile;
};
export type FolderNode = {
  type: 'folder';
  /** Row label; a compacted chain of folders joins its names, e.g. `src/lib`. */
  name: string;
  /** Full path of the deepest folder the row stands for. */
  path: string;
  children: TreeNode[];
};
export type TreeNode = FileNode | FolderNode;

/**
 * Nest changed files under their folders: folders first, then by name. A folder
 * whose only child is another folder shares its row, e.g. `src/lib`.
 */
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
  return compactFolders(root);
}

/** Merge each folder that holds only one folder into a single row. */
function compactFolders(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes.map((node) => {
    if (node.type === 'file') return node;
    let folder = node;
    let name = node.name;
    while (folder.children.length === 1) {
      const only = folder.children[0];
      if (only?.type !== 'folder') break;
      folder = only;
      name = `${name}/${folder.name}`;
    }
    return {
      type: 'folder',
      name,
      path: folder.path,
      children: compactFolders(folder.children),
    };
  });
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

/**
 * The tree with only `files` left in it, dropping folders they empty. Rows are
 * not compacted again, so each folder keeps its name and path while filtering.
 */
export function pruneFileTree(
  nodes: readonly TreeNode[],
  files: readonly DiffFile[],
): TreeNode[] {
  const keep = new Set(files.map((file) => file.filename));
  const prune = (list: readonly TreeNode[]): TreeNode[] =>
    list.flatMap((node): TreeNode[] => {
      if (node.type === 'file') return keep.has(node.path) ? [node] : [];
      const children = prune(node.children);
      return children.length > 0 ? [{ ...node, children }] : [];
    });
  return prune(nodes);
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
