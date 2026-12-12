import { describe, expect, test } from 'vitest';
import { detectFormat } from '../../src/input/detect.js';

describe('detectFormat: content type', () => {
  test.each([
    ['text/html', 'html'],
    ['text/html; charset=utf-8', 'html'],
    ['TEXT/HTML', 'html'],
    ['application/xhtml+xml', 'html'],
    ['text/markdown; charset=UTF-8', 'markdown'],
    ['text/plain', 'text'],
  ] as const)('%s -> %s', (contentType, expected) => {
    expect(detectFormat({ contentType, content: '# heading' })).toBe(expected);
  });

  test('wins over the extension', () => {
    expect(detectFormat({ contentType: 'text/html', name: '/notes.md', content: '# heading' })).toBe('html');
    expect(detectFormat({ contentType: 'text/markdown', name: '/page.html', content: '<html>' })).toBe('markdown');
  });

  test('text/plain defers to the extension, which raw file hosts rely on', () => {
    expect(detectFormat({ contentType: 'text/plain; charset=utf-8', name: '/README.md', content: 'x' })).toBe('markdown');
    expect(detectFormat({ contentType: 'text/plain', name: '/page.html', content: 'x' })).toBe('html');
    expect(detectFormat({ contentType: 'text/plain', name: '/LICENSE', content: '<html>' })).toBe('text');
  });

  test('an unrecognised or missing content type falls through', () => {
    expect(detectFormat({ contentType: 'application/octet-stream', name: 'a.md', content: '<html>' })).toBe('markdown');
    expect(detectFormat({ contentType: null, content: '<html>' })).toBe('html');
  });
});

describe('detectFormat: extension', () => {
  test.each([
    ['page.html', 'html'],
    ['page.htm', 'html'],
    ['page.xhtml', 'html'],
    ['PAGE.HTML', 'html'],
    ['notes.md', 'markdown'],
    ['notes.markdown', 'markdown'],
    ['notes.mdx', 'markdown'],
    ['notes.txt', 'text'],
    ['/docs/v1.2/guide.md', 'markdown'],
  ] as const)('%s -> %s', (name, expected) => {
    expect(detectFormat({ name, content: '<html><body>plain words' })).toBe(expected);
  });

  test('an unknown extension or a dot in a directory name falls through to the sniff', () => {
    expect(detectFormat({ name: 'page.php', content: '<!DOCTYPE html><title>x</title>' })).toBe('html');
    expect(detectFormat({ name: '/site.html/readme', content: '# heading' })).toBe('markdown');
  });
});

describe('detectFormat: content sniff', () => {
  test.each([
    ['<!DOCTYPE html>\n<title>x</title>'],
    ['<HTML lang="en">'],
    ['\n\n<head><meta charset="utf-8"></head>'],
    ['<body class="page">hello'],
    ['<div>a</div><p>b</p><span>c</span>'],
    ['<h1>Title</h1>\n<p>one</p>\n<a href="/x">two</a>'],
  ])('%j is html', (content) => {
    expect(detectFormat({ content })).toBe('html');
  });

  test.each([
    ['# Title\n\nSome *markdown* with a [link](https://example.com).'],
    ['Markdown with a little inline HTML: <span>one</span> and <div>two</div>.'],
    ['Compare a<b and x>y, or mention <divider> and <pre> in prose.'],
    ['just some words'],
    [''],
  ])('%j is markdown', (content) => {
    expect(detectFormat({ content })).toBe('markdown');
  });

  test('looks only at the first 2,048 characters', () => {
    const late = `${'word '.repeat(500)}<html><body><div>x</div><p>y</p><span>z</span>`;
    expect(late.indexOf('<html>')).toBeGreaterThan(2048);
    expect(detectFormat({ content: late })).toBe('markdown');
    expect(detectFormat({ content: `${' '.repeat(2000)}<html>` })).toBe('html');
  });
});
