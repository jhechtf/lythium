import { describe, expect, it } from 'vitest';
import { checkoutCommand } from './stackCommand.ts';

describe('checkoutCommand', () => {
  it('checks out an ordinary branch', () => {
    expect(checkoutCommand('feat/lyt-157_stack.v2')).toBe(
      'ly checkout feat/lyt-157_stack.v2',
    );
  });

  it.each([
    'a;id',
    '$(id)',
    '`id`',
    'a&b',
    'a|b',
    "a'b",
    'a"b',
    '%PATH%',
    '--force',
    'a\nid',
    '',
  ])('refuses %j, which a shell could read as more than a name', (name) => {
    expect(checkoutCommand(name)).toBeNull();
  });
});
