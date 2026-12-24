import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory Conf with Conf's dotted-path semantics for get/set.
const data = vi.hoisted(() => new Map<string, unknown>());
const confOptions = vi.hoisted(() => [] as unknown[]);
vi.mock('conf', () => ({
  default: class {
    constructor(options: unknown) {
      confOptions.push(options);
    }
    get(key: string) {
      if (key.includes('.')) throw new Error(`dotted key: ${key}`);
      return data.get(key);
    }
    set(key: string, value: unknown) {
      if (key.includes('.')) throw new Error(`dotted key: ${key}`);
      data.set(key, structuredClone(value));
    }
    has(key: string) {
      return data.has(key);
    }
    delete(key: string) {
      data.delete(key);
    }
  },
}));

import {
  deleteCredential,
  getCredential,
  setCredential,
} from '../credentials.ts';

beforeEach(() => data.clear());

describe('credential store', () => {
  it('is written owner-only, since it holds tokens', () => {
    getCredential('github', 'github.com');
    expect(confOptions).toContainEqual(
      expect.objectContaining({
        projectName: 'lythium',
        configFileMode: 0o600,
      }),
    );
  });
});

describe('credentials', () => {
  it('reads a legacy githubToken as a github.com PAT', () => {
    data.set('githubToken', 'ghp_legacy');
    expect(getCredential('github', 'github.com')).toEqual({
      provider: 'github',
      host: 'github.com',
      kind: 'pat',
      token: 'ghp_legacy',
    });
    // Not applied to other hosts or providers.
    expect(getCredential('github', 'ghe.example.com')).toBeUndefined();
    expect(getCredential('gitlab', 'github.com')).toBeUndefined();
  });

  it('drops the legacy key when a github.com credential is saved', () => {
    data.set('githubToken', 'ghp_legacy');
    setCredential({
      provider: 'github',
      host: 'github.com',
      kind: 'device',
      accessToken: 'ghu_x',
    });
    expect(data.has('githubToken')).toBe(false);
    expect(getCredential('github', 'github.com')).toMatchObject({
      kind: 'device',
      accessToken: 'ghu_x',
    });
  });

  it('keeps credentials separate per provider and host', () => {
    setCredential({
      provider: 'github',
      host: 'github.com',
      kind: 'pat',
      token: 'a',
    });
    setCredential({
      provider: 'gitlab',
      host: 'gitlab.example.com',
      kind: 'pat',
      token: 'b',
    });

    expect(getCredential('github', 'github.com')).toMatchObject({ token: 'a' });
    expect(getCredential('gitlab', 'gitlab.example.com')).toMatchObject({
      token: 'b',
    });
  });

  it('deletes a stored credential and any legacy token', () => {
    data.set('githubToken', 'ghp_legacy');
    expect(deleteCredential('github', 'github.com')).toBe(true);
    expect(getCredential('github', 'github.com')).toBeUndefined();
    expect(deleteCredential('github', 'github.com')).toBe(false);
  });
});
