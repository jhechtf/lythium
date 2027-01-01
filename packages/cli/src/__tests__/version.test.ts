import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import packageJson from '#package.json' with { type: 'json' };
import { createUninitializedRepo } from './helpers/repo.ts';

it('prints the version and the commit ly was built from, not the one in the current repo', () => {
  const built = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
  }).trim();

  const { stdout, status } = createUninitializedRepo().ly(['--version']);

  expect(status).toBe(0);
  expect(stdout.trim().replace('-dirty', '')).toBe(
    `${packageJson.version} (${built})`,
  );
});
