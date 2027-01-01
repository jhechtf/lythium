import { execFileSync } from 'node:child_process';
import { defineConfig } from 'tsdown';

function git(...args: string[]): string {
  return execFileSync('git', args, {
    cwd: import.meta.dirname,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

/** The commit being built, `-dirty` with uncommitted CLI changes; empty outside git. */
function commitSha(): string {
  try {
    const sha = git('rev-parse', '--short', 'HEAD');
    return git('status', '--porcelain', '--', '.') ? `${sha}-dirty` : sha;
  } catch {
    return '';
  }
}

export default defineConfig({
  entry: 'src/index.ts',
  format: 'esm',
  target: 'node24',
  outDir: 'dist',
  define: { __COMMIT_SHA__: JSON.stringify(commitSha()) },
});
