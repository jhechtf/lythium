import { describe, expect, it } from 'vitest';
import { createTempRepo, isolatedEnv } from './helpers/repo.ts';

describe('ly auth login --with-token', () => {
  it('reads the token from piped stdin, not a prompt', () => {
    const { dir, ly } = createTempRepo();
    // Piped, empty stdin: no TTY, so no prompt; it fails before any network call.
    const result = ly(['auth', 'login', '--with-token'], '', isolatedEnv(dir));
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('No token provided');
  });

  it('rejects a token with a line break without echoing it', () => {
    const { dir, ly } = createTempRepo();
    const result = ly(
      ['auth', 'login', '--with-token'],
      'ghp_secret\nextra',
      isolatedEnv(dir),
    );
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('invalid characters');
    expect(result.stdout + result.stderr).not.toContain('ghp_secret');
  });

  it('does not echo the token when validation cannot reach GitHub', () => {
    const { dir, ly } = createTempRepo();
    // Nothing listens on port 9, so fetchUser fails without any real network.
    const env = {
      ...isolatedEnv(dir),
      LY_GITHUB_API_URL: 'http://127.0.0.1:9',
    };
    const result = ly(['auth', 'login', '--with-token'], 'ghp_secret', env);
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('Could not reach GitHub');
    expect(result.stdout + result.stderr).not.toContain('ghp_secret');
  });
});

describe('ly auth status', () => {
  it('reports not logged in with no stored credential', () => {
    const { dir, ly } = createTempRepo();
    const result = ly(['auth', 'status'], undefined, isolatedEnv(dir));
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Not logged in');
  });
});
