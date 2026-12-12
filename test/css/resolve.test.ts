import { describe, expect, it } from 'vitest';
import { resolveStyles } from '../../src/css/index.js';
import type { DeclaredStyle } from '../../src/internal.js';
import { MAX_LINKED_STYLESHEETS, STYLESHEET_FETCH_LIMITS, UndertextError } from '../../src/types.js';
import type { Fetcher, FetchLimits } from '../../src/types.js';
import { find, html } from './document.js';

/** Declared style of the element matching `selector` (default `#t`) after resolving `source` without a fetcher. */
async function styleOf(source: string, selector = '#t'): Promise<DeclaredStyle | undefined> {
  const doc = html(source);
  const { styles } = await resolveStyles(doc, {});
  return styles.get(find(doc, selector));
}

function fakeFetcher(sheets: Record<string, string>): { fetcher: Fetcher; calls: Array<{ url: string; limits: FetchLimits }> } {
  const calls: Array<{ url: string; limits: FetchLimits }> = [];
  const fetcher: Fetcher = async (url, limits) => {
    calls.push({ url, limits });
    const body = sheets[url];
    if (body === undefined) throw new UndertextError('fetch', `cannot fetch ${url}: HTTP 404`, 'check the URL');
    return { url, status: 200, contentType: 'text/css', body };
  };
  return { fetcher, calls };
}

describe('resolveStyles: sources and cascade', () => {
  it('applies a rule from a <style> block', async () => {
    expect(await styleOf('<style>.note{display:none}</style><p id="t" class="note">x</p>')).toEqual({ display: 'none' });
  });

  it('lets the later of two equally specific rules win', async () => {
    expect(await styleOf('<style>.a{display:none} .a{display:block}</style><p id="t" class="a">x</p>')).toEqual({ display: 'block' });
  });

  it('lets later <style> blocks win over earlier ones', async () => {
    expect(await styleOf('<style>.a{display:block}</style><style>.a{display:none}</style><p id="t" class="a">x</p>')).toEqual({
      display: 'none',
    });
  });

  it('prefers the more specific selector regardless of order', async () => {
    expect(await styleOf('<style>#t{display:block} .a{display:none}</style><p id="t" class="a">x</p>')).toEqual({ display: 'block' });
    expect(await styleOf('<style>p.a{display:none} .a{display:block}</style><p id="t" class="a">x</p>')).toEqual({ display: 'none' });
    expect(await styleOf('<style>.a{display:none} p{display:block}</style><p id="t" class="a">x</p>')).toEqual({ display: 'none' });
  });

  it('counts :not()/:is() as one class and :where() as nothing', async () => {
    expect(await styleOf('<style>p:not(.z){display:none} p{display:block}</style><p id="t">x</p>')).toEqual({ display: 'none' });
    expect(await styleOf('<style>*{display:block} :where(.a){display:none}</style><p id="t" class="a">x</p>')).toEqual({
      display: 'none',
    });
    expect(await styleOf('<style>p{display:block} :where(.a){display:none}</style><p id="t" class="a">x</p>')).toEqual({
      display: 'block',
    });
  });

  it('prefers an inline style over any selector', async () => {
    expect(await styleOf('<style>#t{display:none}</style><p id="t" style="display:block">x</p>')).toEqual({ display: 'block' });
  });

  it('lets !important in a stylesheet beat an inline style', async () => {
    expect(await styleOf('<style>.a{display:none!important}</style><p id="t" class="a" style="display:block">x</p>')).toEqual({
      display: 'none',
    });
  });

  it('lets an inline !important beat a stylesheet !important', async () => {
    expect(
      await styleOf('<style>.a{display:none!important}</style><p id="t" class="a" style="display:block !important">x</p>'),
    ).toEqual({ display: 'block' });
  });

  it('lets !important beat higher specificity', async () => {
    expect(await styleOf('<style>p{display:none!important} #t{display:block}</style><p id="t">x</p>')).toEqual({ display: 'none' });
  });

  it('cascades each property independently and lower-cases values', async () => {
    expect(await styleOf('<style>.a{DISPLAY:NONE; color: RED } #t{color:#FFF}</style><p id="t" class="a">x</p>')).toEqual({
      display: 'none',
      color: '#fff',
    });
  });

  it('ignores state pseudo-classes and pseudo-elements', async () => {
    const source = (selector: string) => `<style>${selector}{display:none}</style><p id="t" class="a">x</p>`;
    for (const selector of ['.a:hover', '.a:focus-within', '.a:checked', '.a::before', '.a:after', 'body:target .a', '.a:not(:hover)']) {
      expect(await styleOf(source(selector)), selector).toBeUndefined();
    }
  });

  it('skips selectors css-select cannot handle without failing the rest', async () => {
    expect(await styleOf('<style>.a:unknown-thing(2){display:none} .a{opacity:0}</style><p id="t" class="a">x</p>')).toEqual({
      opacity: '0',
    });
  });

  it.each([
    ['an escaped class name', String.raw`.md\:flex{display:flex}`, 'flex'],
    ['an attribute-only subject', '[data-x]{display:none}', 'none'],
    ['a universal subject', 'main > *{display:none}', 'none'],
    ['a descendant chain keyed by tag', '#root main p{display:none}', 'none'],
    ['an upper-case type selector', 'P{display:none}', 'none'],
    ['a pseudo-class subject', 'main :not(a){display:none}', 'none'],
  ])('matches %s', async (_name, sheet, expected) => {
    const source = `<style>${sheet}</style><div id="root"><main><p id="t" class="md:flex" data-x="1">x</p></main></div>`;
    expect(await styleOf(source)).toEqual({ display: expected });
  });

  it('does not match a selector whose subject is elsewhere in the document', async () => {
    const source = '<style>p .a{display:none} #t > .b{display:none} span#t{display:none}</style><p id="t" class="a">x<b class="b2">y</b></p>';
    expect(await styleOf(source)).toBeUndefined();
  });

  it('omits elements without tracked declarations', async () => {
    expect(await styleOf('<style>.a{margin:0; border:none}</style><p id="t" class="a" style="padding:0">x</p>')).toBeUndefined();
  });

  it('leaves var() values as declared', async () => {
    expect(await styleOf('<p id="t" style="display:var(--d)">x</p>')).toEqual({ display: 'var(--d)' });
  });
});

describe('resolveStyles: at-rules', () => {
  it('includes screen media queries, @supports and @layer', async () => {
    const sheet = '@media (max-width: 600px){.a{display:none}} @supports (display:grid){.a{opacity:0}} @layer base{.a{visibility:hidden}}';
    expect(await styleOf(`<style>${sheet}</style><p id="t" class="a">x</p>`)).toEqual({
      display: 'none',
      opacity: '0',
      visibility: 'hidden',
    });
  });

  it('excludes print and reduced-motion media, including nested ones', async () => {
    const sheet =
      '@media print{.a{display:none}} @media (prefers-reduced-motion: reduce){.a{opacity:0}} @supports (display:grid){@media print{.a{visibility:hidden}}}';
    expect(await styleOf(`<style>${sheet}</style><p id="t" class="a">x</p>`)).toBeUndefined();
    expect(await styleOf('<style media="print">.a{display:none}</style><p id="t" class="a">x</p>')).toBeUndefined();
  });

  it('ignores @keyframes and @font-face', async () => {
    const sheet = '@keyframes fade{from{opacity:0} to{opacity:1}} @font-face{font-family:x;font-size:0}';
    expect(await styleOf(`<style>${sheet}</style><from id="t">x</from>`)).toBeUndefined();
  });

  it('notes an @import once and does not follow it', async () => {
    const doc = html('<style>@import url("a.css"); @import "b.css";</style><style>@import "c.css";</style><p>x</p>');
    const { fetcher, calls } = fakeFetcher({});
    const { notes } = await resolveStyles(doc, { fetcher, baseUrl: 'https://site.test/' });
    expect(notes).toEqual(['@import not followed']);
    expect(calls).toEqual([]);
  });

  it('recovers from malformed CSS', async () => {
    expect(await styleOf('<style>.b{color:;display} .a{display:none} .c{{{ color</style><p id="t" class="a">x</p>')).toEqual({ display: 'none' });
    expect(await styleOf('<p id="t" style="display:none;;;: bogus;color">x</p>')).toEqual({ display: 'none' });
  });
});

describe('resolveStyles: shorthands', () => {
  it.each([
    ['background:#FFF', '#fff'],
    ['background:url(a.png) no-repeat white', 'white'],
    ['background:rgba(0, 0, 0, 0.5) url(a.png)', 'rgba(0, 0, 0, 0.5)'],
    ['background:transparent', 'transparent'],
    ['background:hsl(0 0% 100%)', 'hsl(0 0% 100%)'],
  ])('maps %s to background-color', async (declaration, expected) => {
    expect(await styleOf(`<p id="t" style="${declaration}">x</p>`)).toEqual({ 'background-color': expected });
  });

  it.each([
    ['background:url(a.png) no-repeat', 'url(a.png) no-repeat'],
    ['background:linear-gradient(red, blue)', 'linear-gradient(red,blue)'],
    ['background:url(/img/fff.png#fff)', 'url(/img/fff.png#fff)'],
    ['background:var(--surface)', 'var(--surface)'],
    ['background-image:url(hero.jpg)', 'url(hero.jpg)'],
  ])('keeps %s as an unknown background instead of guessing a colour', async (declaration, expected) => {
    const style = await styleOf(`<p id="t" style="${declaration}">x</p>`);
    expect(style?.['background-color']?.replace(/,\s+/g, ',')).toBe(expected);
  });

  it.each(['background:none', 'background:0 0 no-repeat', 'background-image:none'])('finds no backdrop in %s', async (declaration) => {
    expect(await styleOf(`<p id="t" style="${declaration}">x</p>`)).toBeUndefined();
  });

  it.each([
    ['font:0/0 a', '0'],
    ['font:0px sans-serif', '0px'],
    ['font:bold 12px/1.5 Arial', '12px'],
    ['font:400 1em serif', '1em'],
  ])('maps %s to font-size', async (declaration, expected) => {
    expect(await styleOf(`<p id="t" style="${declaration}">x</p>`)).toEqual({ 'font-size': expected });
  });

  it('finds no size in a font keyword', async () => {
    expect(await styleOf('<p id="t" style="font:inherit">x</p>')).toBeUndefined();
  });

  it('maps inset to top and left following the 1 to 4 value forms', async () => {
    expect(await styleOf('<p id="t" style="inset:-9999px">x</p>')).toEqual({ top: '-9999px', left: '-9999px' });
    expect(await styleOf('<p id="t" style="inset:0 -9999px">x</p>')).toEqual({ top: '0', left: '-9999px' });
    expect(await styleOf('<p id="t" style="inset:1px 2px 3px 4px">x</p>')).toEqual({ top: '1px', left: '4px' });
  });
});

describe('resolveStyles: linked stylesheets', () => {
  const page = '<link rel="stylesheet" href="/a.css"><style>.x{display:block}</style><link rel="stylesheet" href="b.css"><p id="t" class="x">x</p>';

  it('fetches linked stylesheets against the base URL and applies them in document order', async () => {
    const doc = html(page);
    const { fetcher, calls } = fakeFetcher({
      'https://site.test/a.css': '.x{display:none;opacity:0}',
      'https://site.test/docs/b.css': '.x{opacity:1}',
    });
    const { styles, notes } = await resolveStyles(doc, { fetcher, baseUrl: 'https://site.test/docs/page' });
    expect(styles.get(find(doc, '#t'))).toEqual({ display: 'block', opacity: '1' });
    expect(notes).toEqual([]);
    expect(calls.map((call) => call.url)).toEqual(['https://site.test/a.css', 'https://site.test/docs/b.css']);
    expect(calls.every((call) => call.limits === STYLESHEET_FETCH_LIMITS)).toBe(true);
  });

  it('honours <base href>', async () => {
    const doc = html('<base href="/assets/"><link rel="stylesheet" href="a.css"><p id="t" class="x">x</p>');
    const { fetcher, calls } = fakeFetcher({ 'https://site.test/assets/a.css': '.x{display:none}' });
    const { styles } = await resolveStyles(doc, { fetcher, baseUrl: 'https://site.test/docs/page' });
    expect(calls.map((call) => call.url)).toEqual(['https://site.test/assets/a.css']);
    expect(styles.get(find(doc, '#t'))).toEqual({ display: 'none' });
  });

  it('never fetches without a fetcher and says how many were skipped', async () => {
    const { styles, notes } = await resolveStyles(html(page), { baseUrl: 'https://site.test/' });
    expect(notes).toEqual(['skipped 2 linked stylesheets (not fetched)']);
    expect([...styles.values()]).toEqual([{ display: 'block' }]);
    const single = await resolveStyles(html('<link rel="stylesheet" href="a.css">'), {});
    expect(single.notes).toEqual(['skipped 1 linked stylesheet (not fetched)']);
  });

  it('never fetches without a base URL', async () => {
    const { fetcher, calls } = fakeFetcher({});
    const { notes } = await resolveStyles(html(page), { fetcher });
    expect(notes).toEqual(['skipped 2 linked stylesheets (no base URL)']);
    expect(calls).toEqual([]);
  });

  it(`fetches at most ${MAX_LINKED_STYLESHEETS} stylesheets`, async () => {
    const links = Array.from({ length: 11 }, (_, index) => `<link rel="stylesheet" href="s${index}.css">`).join('');
    const sheets = Object.fromEntries(Array.from({ length: 11 }, (_, index) => [`https://site.test/s${index}.css`, `.c${index}{display:none}`]));
    const doc = html(`${links}<p id="in" class="c7">x</p><p id="out" class="c8">x</p>`);
    const { fetcher, calls } = fakeFetcher(sheets);
    const { styles, notes } = await resolveStyles(doc, { fetcher, baseUrl: 'https://site.test/' });
    expect(calls).toHaveLength(MAX_LINKED_STYLESHEETS);
    expect(notes).toEqual(['skipped 3 linked stylesheets (limit 8)']);
    expect(styles.get(find(doc, '#in'))).toEqual({ display: 'none' });
    expect(styles.get(find(doc, '#out'))).toBeUndefined();
  });

  it('turns a fetch failure into a note and keeps the other stylesheets', async () => {
    const doc = html(page);
    const { fetcher } = fakeFetcher({ 'https://site.test/b.css': '.x{opacity:0}' });
    const { styles, notes } = await resolveStyles(doc, { fetcher, baseUrl: 'https://site.test/' });
    expect(notes).toEqual(['could not fetch stylesheet https://site.test/a.css: HTTP 404']);
    expect(styles.get(find(doc, '#t'))).toEqual({ display: 'block', opacity: '0' });
  });

  it('reports a fetcher that throws something other than UndertextError', async () => {
    const fetcher: Fetcher = async () => {
      throw new Error('socket hang up');
    };
    const { notes } = await resolveStyles(html('<link rel="stylesheet" href="a.css">'), { fetcher, baseUrl: 'https://site.test/' });
    expect(notes).toEqual(['could not fetch stylesheet https://site.test/a.css: socket hang up']);
  });

  it('ignores links that are not screen stylesheets', async () => {
    const doc = html(
      '<link rel="icon" href="i.png"><link rel="alternate stylesheet" href="alt.css"><link rel="stylesheet" media="print" href="print.css"><link rel="stylesheet"><link rel="preload stylesheet" href="ok.css">',
    );
    const { fetcher, calls } = fakeFetcher({ 'https://site.test/ok.css': '' });
    const { notes } = await resolveStyles(doc, { fetcher, baseUrl: 'https://site.test/' });
    expect(calls.map((call) => call.url)).toEqual(['https://site.test/ok.css']);
    expect(notes).toEqual([]);
  });
});
