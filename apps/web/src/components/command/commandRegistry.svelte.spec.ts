import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandRegistry, commands } from './command.svelte.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('CommandRegistry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has no placeholder commands', () => {
    expect(commands.has('editor.lookup.file')).toBe(false);
    expect(commands.has('editor.lookup.dir')).toBe(false);
  });

  it('runs a sync handler', async () => {
    const registry = new CommandRegistry();
    const handler = vi.fn();
    registry.register({ command: 'test.sync', title: 'Sync', handler });
    await expect(registry.execute('test.sync')).resolves.toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('waits for an async handler to finish', async () => {
    const registry = new CommandRegistry();
    const gate = deferred();
    let finished = false;
    registry.register({
      command: 'test.async',
      title: 'Async',
      handler: async () => {
        await gate.promise;
        finished = true;
      },
    });
    let settled = false;
    const run = registry.execute('test.async').then((ran) => {
      settled = true;
      return ran;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    gate.resolve();
    await expect(run).resolves.toBe(true);
    expect(finished).toBe(true);
  });

  it('passes on a handler error', async () => {
    const registry = new CommandRegistry();
    registry.register({
      command: 'test.fails',
      title: 'Fails',
      handler: async () => {
        throw new Error('boom');
      },
    });
    await expect(registry.execute('test.fails')).rejects.toThrow('boom');
  });

  it('runs nothing for a missing or removed ID', async () => {
    const registry = new CommandRegistry();
    const handler = vi.fn();
    await expect(registry.execute('test.missing')).resolves.toBe(false);
    const unregister = registry.register({
      command: 'test.stale',
      title: 'Stale',
      handler,
    });
    unregister();
    await expect(registry.execute('test.stale')).resolves.toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps the first registration of a duplicate ID', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const registry = new CommandRegistry();
    const first = vi.fn();
    const second = vi.fn();
    registry.register({ command: 'test.dup', title: 'First', handler: first });
    registry.addToGroup('test.dup', 'review');
    const rejected = registry.register({
      command: 'test.dup',
      title: 'Second',
      handler: second,
    });
    expect(error).toHaveBeenCalledWith('command "test.dup" already registered');

    rejected();
    expect(registry.get('test.dup')?.title).toBe('First');
    expect(registry.groupsOf('test.dup')).toEqual(['review']);
    await registry.execute('test.dup');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it('unregisters once, and a stale disposer leaves a newer registration', () => {
    const registry = new CommandRegistry();
    const unregisterOld = registry.register({
      command: 'test.reuse',
      title: 'Old',
      handler: () => {},
    });
    unregisterOld();
    unregisterOld();
    expect(registry.has('test.reuse')).toBe(false);

    registry.register({
      command: 'test.reuse',
      title: 'New',
      handler: () => {},
    });
    registry.addToGroup('test.reuse', 'review');
    unregisterOld();
    expect(registry.get('test.reuse')?.title).toBe('New');
    expect(registry.groupsOf('test.reuse')).toEqual(['review']);
  });

  it('groups registered commands without duplicate membership', () => {
    const registry = new CommandRegistry();
    const a = { command: 'test.a', title: 'A', handler: () => {} };
    const b = { command: 'test.b', title: 'B', handler: () => {} };
    registry.register(a);
    registry.register(b);

    expect(registry.addToGroup('test.unknown', 'review')).toBe(false);
    expect(registry.groups.has('review')).toBe(false);

    expect(registry.addToGroup('test.a', 'review')).toBe(true);
    expect(registry.addToGroup('test.a', 'review')).toBe(true);
    registry.addToGroup('test.b', 'review');
    registry.addToGroup('test.a', 'files');

    expect(registry.group('review')).toEqual([a, b]);
    expect(registry.group('files')).toEqual([a]);
    expect(registry.group('nothing')).toEqual([]);
    expect(registry.groupsOf('test.a')).toEqual(['review', 'files']);

    registry.removeFromGroup('test.a', 'files');
    expect(registry.groups.has('files')).toBe(false);
    expect(registry.has('test.a')).toBe(true);
  });

  it('removes group membership with the command', () => {
    const registry = new CommandRegistry();
    const unregister = registry.register({
      command: 'test.grouped',
      title: 'Grouped',
      handler: () => {},
    });
    registry.register({
      command: 'test.other',
      title: 'Other',
      handler: () => {},
    });
    registry.addToGroup('test.grouped', 'review');
    registry.addToGroup('test.other', 'review');
    registry.addToGroup('test.grouped', 'solo');

    unregister();
    expect(registry.groupsOf('test.grouped')).toEqual([]);
    expect(registry.group('review').map((c) => c.command)).toEqual([
      'test.other',
    ]);
    expect(registry.groups.has('solo')).toBe(false);
    expect(registry.entities.map(([id]) => id)).toEqual(['test.other']);
  });
});
