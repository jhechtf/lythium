import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { shellQuote } from '../restack.ts';

describe('shellQuote', () => {
  it('leaves ordinary branch names unquoted', () => {
    expect(shellQuote('feat/lyt-6-web.ui@v2')).toBe('feat/lyt-6-web.ui@v2');
  });

  it.runIf(process.platform !== 'win32')(
    'makes sh read the name as one literal word',
    () => {
      for (const name of ["it's", 'a&b', 'x;$(touch y)', 'p q', '`id`']) {
        const out = execFileSync(
          'sh',
          ['-c', `printf %s ${shellQuote(name)}`],
          {
            encoding: 'utf8',
          },
        );
        expect(out).toBe(name);
      }
    },
  );

  it('quotes names with shell syntax', () => {
    expect(shellQuote('a&b')).toBe("'a&b'");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  });
});
