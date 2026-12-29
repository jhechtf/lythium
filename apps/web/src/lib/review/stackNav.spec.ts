import { describe, expect, it } from 'vitest';
import { MAX_STACK_PRS, parseStackParam, prHref } from './stackNav.ts';

describe('parseStackParam', () => {
  it('reads the submitted PRs bottom to top', () => {
    expect(parseStackParam('10,11,12', 11)).toEqual([10, 11, 12]);
  });

  it('ignores a missing, single or malformed list', () => {
    for (const value of [
      null,
      '',
      '11',
      '10,,11',
      '10,x',
      '10,-1',
      '10,1.5',
      '0,11',
      '010,11',
      '10, 11',
      '10,11,10',
      '10,99999999999',
    ]) {
      expect(parseStackParam(value, 11), String(value)).toBeNull();
    }
  });

  it('ignores a list without the PR being viewed', () => {
    expect(parseStackParam('10,12', 11)).toBeNull();
  });

  it('ignores an oversized list', () => {
    const many = Array.from({ length: MAX_STACK_PRS + 1 }, (_, i) => i + 1);
    expect(parseStackParam(many.join(','), 1)).toBeNull();
    expect(parseStackParam(many.slice(1).join(','), 2)).toHaveLength(
      MAX_STACK_PRS,
    );
  });
});

describe('prHref', () => {
  it('keeps the stack for a PR in it', () => {
    expect(prHref('acme', 'web', 12, [10, 11, 12])).toBe(
      '/pr/acme/web/12?stack=10,11,12',
    );
  });

  it('drops it for a PR outside it, or without one', () => {
    expect(prHref('acme', 'web', 9, [10, 11])).toBe('/pr/acme/web/9');
    expect(prHref('acme', 'web', 9, null)).toBe('/pr/acme/web/9');
  });
});
