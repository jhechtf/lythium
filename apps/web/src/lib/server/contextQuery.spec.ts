import { describe, expect, it } from 'vitest';
import { contextQuery } from './contextQuery.ts';

describe('contextQuery', () => {
  it('passes on only the sha and path', () => {
    const url = new URL(
      'http://x/pr/o/r/1/context/file?sha=abc&path=src%2Fa%20b.ts&ref=main&repo=evil%2Ffork',
    );
    expect(contextQuery(url)).toBe('sha=abc&path=src%2Fa+b.ts');
  });

  it('sends empty values rather than leaving them out', () => {
    expect(contextQuery(new URL('http://x/'))).toBe('sha=&path=');
  });
});
