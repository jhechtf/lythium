// Runs in the browser project (`.svelte.spec`): parsing needs a DOM.
import { describe, expect, it } from 'vitest';
import { readDescription } from './description.ts';

const PR = 'https://github.com/acme/web/pull/8';
const read = (html: string | null) => readDescription(html, PR);

describe('readDescription', () => {
  it.each([null, '', '<p></p>\n'])('is null without content: %j', (html) => {
    expect(read(html)).toBeNull();
  });

  it.each([
    ['the first paragraph', '<p>One\ntwo.</p><p>Three.</p>', 'One two.'],
    [
      'past a template heading',
      '<h2>Summary</h2><p>Real text.</p>',
      'Real text.',
    ],
    ['past an issue line', '<p>Closes #12</p><p>Real text.</p>', 'Real text.'],
    [
      'past linked issues before a line break',
      '<p>Fixes <a href="https://linear.app/x">LYT-69</a>, LYT-70<br>\nReal text.</p>',
      'Real text.',
    ],
    [
      'a sentence that only starts so',
      '<p>Fixes #12 by retrying.</p>',
      'Fixes #12 by retrying.',
    ],
    [
      'a list item without its children',
      '<ul><li>Top<ul><li>Nested</li></ul></li></ul>',
      'Top',
    ],
    ['a heading when there is nothing else', '<h2>Only this</h2>', 'Only this'],
    [
      'the issue line when there is nothing else',
      '<p>Closes #12</p>',
      'Closes #12',
    ],
  ])('previews %s', (_, html, preview) => {
    expect(read(html)?.preview).toBe(preview);
  });

  it('previews a long list of comma-joined URLs without hanging', () => {
    // Few enough URLs that a backtracking pattern fails instead of never ending.
    const line = `Fixes ${Array(26).fill('http://a').join(',')} x`;
    const start = performance.now();
    expect(read(`<p>${line}</p>`)?.preview).toBe(line);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('lists images, but not emoji', () => {
    const out = read(
      '<p><img class="emoji" src="https://github.githubassets.com/e.png"><a href="https://i.test/a.png"><img src="https://i.test/a.png"></a></p>',
    );
    expect(out).toMatchObject({
      preview: '',
      images: ['https://i.test/a.png'],
    });
  });

  it('leaves out the stack section ly submit adds', () => {
    const stack =
      '<hr>\n<p><em>Stack — managed by <a href="https://github.com/jhechtf/lythium">lythium</a>:</em></p>\n<ul><li><code>main</code> (trunk)</li></ul>';
    expect(read(stack)).toBeNull();
    const out = read(`<p>Text.</p><ul><li>Mine</li></ul>${stack}`);
    expect(out?.html).toContain('Mine');
    expect(out?.html).not.toContain('trunk');
    expect(out?.html).not.toContain('<hr>');
  });

  it.each([
    [
      'a sentence that starts like it',
      '<hr><p>Stack — managed by lythium now rejects invalid parents.</p><ul><li>Mine</li></ul>',
    ],
    [
      'the same line without a rule above',
      '<p>Stack — managed by lythium:</p><ul><li>Mine</li></ul>',
    ],
    [
      'the same line without a list below',
      '<hr><p>Stack — managed by lythium:</p><p>Mine</p>',
    ],
  ])('keeps %s', (_, html) => {
    expect(read(html)?.html).toBe(html);
  });

  it('keeps a link it cannot parse', () => {
    expect(read('<p><a href="http://[">a</a></p>')?.html).toContain(
      'href="http://["',
    );
  });

  it('reads links without URL.canParse', () => {
    const canParse = URL.canParse;
    Reflect.deleteProperty(URL, 'canParse');
    try {
      expect(read('<p><a href="/acme">a</a></p>')?.html).toContain(
        'href="https://github.com/acme"',
      );
    } finally {
      URL.canParse = canParse;
    }
  });

  it('opens links in a new tab, relative to GitHub', () => {
    const { html } = read(
      '<p><a href="/acme">a</a><a href="#note">b</a></p>',
    ) ?? {
      html: '',
    };
    expect(html).toContain(
      '<a href="https://github.com/acme" target="_blank" rel="noreferrer">',
    );
    expect(html).toContain('<a href="#note">');
  });
});
