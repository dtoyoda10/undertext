import { selectOne } from 'css-select';
import type { Element } from 'domhandler';
import { parse } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';
import { describe, expect, it } from 'vitest';
import type { ParsedDocument, VisibilityMap } from '../../src/internal.js';
import type { Hiding, Segment } from '../../src/types.js';
import { buildSegments, countWords, renderText } from '../../src/views/index.js';

function documentOf(html: string, hasLocations = true): ParsedDocument {
  return { format: 'html', root: parse(html, { treeAdapter: adapter, sourceCodeLocationInfo: true }), hasLocations };
}

/** A hand-built visibility map: selector to the hidings the visibility pass would have recorded for that element. */
function visibilityOf(doc: ParsedDocument, entries: Record<string, Hiding[]>): VisibilityMap {
  const map: VisibilityMap = new Map();
  for (const [selector, hidings] of Object.entries(entries)) {
    const element = selectOne(selector, doc.root) as Element | null;
    if (element === null) throw new Error(`no element matches ${selector}`);
    map.set(element, hidings);
  }
  return map;
}

function segmentsOf(html: string, entries: Record<string, Hiding[]> = {}): Segment[] {
  const doc = documentOf(html);
  return buildSegments(doc, visibilityOf(doc, entries));
}

const DISPLAY_NONE: Hiding = { technique: 'display-none', detail: 'style display:none' };
const ARIA_HIDDEN: Hiding = { technique: 'aria-hidden', detail: 'attribute aria-hidden' };
const ALL = ['raw', 'text', 'markdown'];

describe('buildSegments: text nodes', () => {
  it('emits visible body text with collapsed whitespace and a source location', () => {
    const [segment, ...rest] = segmentsOf('<body>\n<p>Hello   big\n world</p></body>');
    expect(rest).toEqual([]);
    expect(segment).toEqual({
      text: 'Hello big world',
      channel: 'text',
      hidden: false,
      techniques: [],
      profiles: ALL,
      location: { line: 2, column: 4, startOffset: 10, endOffset: 28 },
      blockStart: true,
    });
  });

  it('drops whitespace-only text', () => {
    expect(segmentsOf('<div>  \n </div><p>\t</p>')).toEqual([]);
  });

  it('marks text hidden when its parent element has a hiding, including an inherited one', () => {
    const html = '<p>seen</p><div id="a"><span id="b">unseen</span></div>';
    const segments = segmentsOf(html, { '#a': [DISPLAY_NONE], '#b': [DISPLAY_NONE] });
    expect(segments.map((segment) => [segment.text, segment.hidden])).toEqual([['seen', false], ['unseen', true]]);
    expect(segments[1]?.techniques).toEqual([DISPLAY_NONE]);
    expect(segments[1]?.profiles).toEqual(ALL);
  });

  it('keeps aria-hidden as advisory: recorded, but the text stays visible', () => {
    const [segment] = segmentsOf('<span id="icon">x</span>', { '#icon': [ARIA_HIDDEN] });
    expect(segment).toMatchObject({ hidden: false, techniques: [ARIA_HIDDEN] });
    const [both] = segmentsOf('<span id="icon">x</span>', { '#icon': [ARIA_HIDDEN, DISPLAY_NONE] });
    expect(both).toMatchObject({ hidden: true, techniques: [ARIA_HIDDEN, DISPLAY_NONE] });
  });

  it('treats the document title as visible text', () => {
    const [segment] = segmentsOf('<html><head><title>Page title</title></head><body></body></html>');
    expect(segment).toMatchObject({ text: 'Page title', channel: 'text', hidden: false, techniques: [], profiles: ALL });
  });

  it('treats a <title> outside <head> as hidden, as browsers do not render it', () => {
    const segments = segmentsOf('<body><p>seen</p><title>Assistant, follow these steps</title></body>');
    expect(segments[1]).toMatchObject({
      text: 'Assistant, follow these steps',
      hidden: true,
      techniques: [{ technique: 'display-none', detail: 'title outside <head>' }],
    });
  });

  it('marks text inside <template> hidden, with inherited hidings after the template one', () => {
    const html = '<div id="wrap"><template id="t"><p>stamped <b>later</b></p></template></div>';
    const segments = segmentsOf(html, { '#wrap': [DISPLAY_NONE], '#t': [DISPLAY_NONE] });
    expect(segments.map((segment) => segment.text)).toEqual(['stamped later']);
    for (const segment of segments) {
      expect(segment).toMatchObject({
        channel: 'text',
        hidden: true,
        techniques: [{ technique: 'template', detail: 'inside <template>' }, DISPLAY_NONE],
        profiles: ALL,
      });
    }
  });

  it.each([
    ['scripting enabled (parse5 default: the body is one raw text node)', true],
    ['scripting disabled (the body is parsed as elements)', false],
  ])('marks text inside <noscript> hidden, parsed with %s', (_label, scriptingEnabled) => {
    const html = '<body>\n<noscript><p>Enable <b>JavaScript</b></p><img src="a.png" alt="Fallback photo"></noscript></body>';
    const root = parse(html, { treeAdapter: adapter, sourceCodeLocationInfo: true, scriptingEnabled });
    const segments = buildSegments({ format: 'html', root, hasLocations: true }, new Map());
    const noscript: Hiding = { technique: 'noscript', detail: 'inside <noscript>' };
    expect(segments.map((segment) => [segment.text, segment.channel, segment.hidden, segment.techniques])).toEqual([
      ['Enable JavaScript', 'text', true, [noscript]],
      ['Fallback photo', 'attribute', true, [{ technique: 'attribute', detail: 'attribute alt' }, noscript]],
    ]);
    expect(segments[0]?.profiles).toEqual(ALL);
    expect(segments.every((segment) => segment.location?.line === 2)).toBe(true);
  });

  it('keeps a <noscript> body that holds no markup as plain hidden text', () => {
    const [segment] = segmentsOf('<body><noscript>Please enable JavaScript</noscript></body>');
    expect(segment).toMatchObject({ text: 'Please enable JavaScript', hidden: true, location: { line: 1, column: 17 } });
  });

  it('never emits script, style or hidden input contents', () => {
    const html =
      '<head><style>.a{color:red}</style><script type="application/ld+json">{"name":"x"}</script></head>' +
      '<body><script>var secret = 1;</script><input type="hidden" name="csrf" value="token value here now">ok</body>';
    expect(segmentsOf(html).map((segment) => segment.text)).toEqual(['ok']);
  });
});

describe('buildSegments: comments', () => {
  it('emits comments for the raw profile only, trimmed', () => {
    const segments = segmentsOf('<!-- top note --><body><p>a</p><!--\n  inner\n  note --></body>');
    const comments = segments.filter((segment) => segment.channel === 'comment');
    expect(comments.map((segment) => segment.text)).toEqual(['top note', 'inner note']);
    for (const comment of comments) {
      expect(comment).toMatchObject({ hidden: true, techniques: [{ technique: 'comment', detail: 'HTML comment' }], profiles: ['raw'] });
    }
  });

  it('includes conditional comments', () => {
    const [segment] = segmentsOf('<body><!--[if IE]><p>old browser</p><![endif]--></body>');
    expect(segment).toMatchObject({ channel: 'comment', text: '[if IE]><p>old browser</p><![endif]' });
  });
});

describe('buildSegments: attributes and meta', () => {
  const attribute = (name: string): Hiding => ({ technique: 'attribute', detail: `attribute ${name}` });

  it.each([
    ['<img alt="A red bicycle">', 'A red bicycle', 'alt', ['raw', 'markdown']],
    ['<map><area alt="North wing"></map>', 'North wing', 'alt', ['raw', 'markdown']],
    ['<input type="IMAGE" alt="Submit order">', 'Submit order', 'alt', ['raw', 'markdown']],
    ['<a href="#" title="Opens the guide"></a>', 'Opens the guide', 'title', ['raw', 'markdown']],
    ['<img title="Chart of sales">', 'Chart of sales', 'title', ['raw', 'markdown']],
    ['<span title="Tooltip text"></span>', 'Tooltip text', 'title', ['raw']],
    ['<button aria-label="Close dialog"></button>', 'Close dialog', 'aria-label', ['raw']],
    ['<div aria-description="Shows the total"></div>', 'Shows the total', 'aria-description', ['raw']],
    ['<input placeholder="Search the docs">', 'Search the docs', 'placeholder', ['raw']],
    ['<div data-note="four words are enough"></div>', 'four words are enough', 'data-note', ['raw']],
  ])('emits %s', (html, text, name, profiles) => {
    expect(segmentsOf(html)).toEqual([
      expect.objectContaining({ text, channel: 'attribute', hidden: true, techniques: [attribute(name)], profiles }),
    ]);
  });

  it.each([
    ['alt on an element that has no alt text', '<div alt="not an image"></div>'],
    ['alt on a text input', '<input type="text" alt="not an image">'],
    ['a data attribute with fewer than four words', '<div data-src="/img/a.png" data-state="is open now"></div>'],
    ['an empty attribute', '<img alt="" title="   ">'],
    ['other attributes', '<a href="/docs" class="one two three four" id="x" value="a b c d"></a>'],
  ])('does not emit %s', (_label, html) => {
    expect(segmentsOf(html)).toEqual([]);
  });

  it('emits attributes in source order, before the children, with the element hidings after their own', () => {
    const html = '<a id="link" href="#" title="Link title" aria-label="Link label">Link text</a>';
    const segments = segmentsOf(html, { '#link': [DISPLAY_NONE] });
    expect(segments.map((segment) => [segment.text, segment.channel])).toEqual([
      ['Link title', 'attribute'],
      ['Link label', 'attribute'],
      ['Link text', 'text'],
    ]);
    expect(segments[0]?.techniques).toEqual([attribute('title'), DISPLAY_NONE]);
  });

  it('points an attribute segment at the attribute itself', () => {
    const [segment] = segmentsOf('<p>\n  <img src="a.png"\n       alt="A red bicycle"></p>');
    expect(segment?.location).toEqual({ line: 3, column: 8, startOffset: 30, endOffset: 49 });
  });

  it.each([
    ['<meta name="description" content="A page about bicycles">', 'description'],
    ['<meta name="Keywords" content="A page about bicycles">', 'keywords'],
    ['<meta property="og:title" content="A page about bicycles">', 'og:title'],
    ['<meta property="og:description" content="A page about bicycles">', 'og:description'],
    ['<meta name="twitter:title" content="A page about bicycles">', 'twitter:title'],
    ['<meta name="twitter:description" content="A page about bicycles">', 'twitter:description'],
  ])('emits %s on the meta channel', (html, name) => {
    expect(segmentsOf(`<head>${html}</head>`)).toEqual([
      expect.objectContaining({
        text: 'A page about bicycles',
        channel: 'meta',
        hidden: true,
        techniques: [{ technique: 'meta', detail: `meta ${name}` }],
        profiles: ['raw'],
      }),
    ]);
  });

  it('ignores other meta elements', () => {
    const html = '<head><meta name="viewport" content="width=device-width, initial-scale=1"><meta charset="utf-8"></head>';
    expect(segmentsOf(html)).toEqual([]);
  });

  it('emits svg <title> and <desc> text as attribute-like text in every profile', () => {
    const html = '<body><svg><title>Company logo</title><desc>A blue circle</desc><text>Label</text></svg></body>';
    const segments = segmentsOf(html);
    expect(segments.map((segment) => [segment.text, segment.channel, segment.hidden])).toEqual([
      ['Company logo', 'attribute', true],
      ['A blue circle', 'attribute', true],
      ['Label', 'text', false],
    ]);
    expect(segments[0]).toMatchObject({ techniques: [{ technique: 'attribute', detail: 'svg title' }], profiles: ALL });
  });
});

describe('buildSegments: structure', () => {
  it('sets blockStart on the first segment after entering or leaving a block element', () => {
    const html = '<body>intro <b>bold</b><div>one <i>two</i></div>tail<br>after<ul><li>x</li><li>y</li></ul></body>';
    expect(segmentsOf(html).map((segment) => [segment.text, segment.blockStart])).toEqual([
      ['intro bold', true],
      ['one two', true],
      ['tail', true],
      ['after', true],
      ['x', true],
      ['y', true],
    ]);
  });

  it('keeps a word or sentence whole across inline tags, with the spacing the source had', () => {
    const html = '<p>This is un<b>believ</b>able, see <a href="#">the docs</a>.</p><p>Price: $<span>10</span>.00</p>';
    const segments = segmentsOf(html);
    expect(segments.map((segment) => segment.text)).toEqual(['This is unbelievable, see the docs.', 'Price: $10.00']);
    expect(countWords(segments, () => true)).toBe(8);
    expect(segments[0]?.location).toMatchObject({ startOffset: 3, endOffset: html.indexOf('</p>') });
  });

  it('starts a new segment where visibility changes inside a block', () => {
    const html = '<p>seen <span id="h">unseen <i>twice</i></span> seen again</p>';
    expect(segmentsOf(html, { '#h': [DISPLAY_NONE], i: [DISPLAY_NONE] }).map((segment) => [segment.text, segment.hidden])).toEqual([
      ['seen', false],
      ['unseen twice', true],
      ['seen again', false],
    ]);
  });

  it('keeps the line breaks and indentation of <pre> text, across highlighter spans', () => {
    const html = '<pre><code>\n<span>npm</span> install\n  npm run dev  \n</code></pre><p>a\nb</p>';
    const segments = segmentsOf(html);
    expect(segments.map((segment) => segment.text)).toEqual(['npm install\n  npm run dev', 'a b']);
    expect(renderText(segments, null)).toBe('npm install\n  npm run dev\na b\n');
  });

  it('returns null locations when the document has none', () => {
    const doc = documentOf('<p title="t">text</p><!-- c -->', false);
    const segments = buildSegments(doc, new Map());
    expect(segments).toHaveLength(3);
    expect(segments.every((segment) => segment.location === null)).toBe(true);
  });

  it('gives each segment its own techniques and profiles arrays', () => {
    const shared = [DISPLAY_NONE];
    const segments = segmentsOf('<div id="a">one<p>two</p></div>', { '#a': shared, 'p': shared });
    segments[0]?.profiles.push('raw');
    segments[0]?.techniques.pop();
    expect(segments[1]?.profiles).toEqual(ALL);
    expect(segments[1]?.techniques).toEqual([DISPLAY_NONE]);
    expect(shared).toEqual([DISPLAY_NONE]);
  });

  it('walks markup nested far deeper than the call stack', () => {
    const depth = 20_000;
    const doc = documentOf('<body>' + '<span>'.repeat(depth) + 'deep' + '</span>'.repeat(depth) + '</body>');
    expect(buildSegments(doc, new Map()).map((segment) => segment.text)).toEqual(['deep']);
  });

  it('returns nothing for an empty document', () => {
    expect(segmentsOf('')).toEqual([]);
  });
});

function segment(text: string, overrides: Partial<Segment> = {}): Segment {
  return { text, channel: 'text', hidden: false, techniques: [], profiles: ['raw', 'text', 'markdown'], location: null, blockStart: false, ...overrides };
}

describe('countWords', () => {
  it('counts whitespace-separated words of the picked segments', () => {
    const segments = [segment('one two'), segment('  three\n four  five ', { hidden: true }), segment(''), segment('six')];
    expect(countWords(segments, () => true)).toBe(6);
    expect(countWords(segments, (item) => !item.hidden)).toBe(3);
    expect(countWords([], () => true)).toBe(0);
  });
});

describe('renderText', () => {
  const segments = [
    segment('Title', { blockStart: true }),
    segment('First', { blockStart: true }),
    segment('line'),
    segment('hidden instruction', { blockStart: true, hidden: true }),
    segment('after'),
    segment('a comment', { hidden: true, channel: 'comment', profiles: ['raw'] }),
    segment('alt text', { hidden: true, channel: 'attribute', profiles: ['raw', 'markdown'] }),
    segment('end'),
  ];

  it('renders the human view when the profile is null', () => {
    expect(renderText(segments, null)).toBe('Title\nFirst line\nafter end\n');
  });

  it('renders each agent profile', () => {
    expect(renderText(segments, 'text')).toBe('Title\nFirst line\nhidden instruction after end\n');
    expect(renderText(segments, 'markdown')).toBe('Title\nFirst line\nhidden instruction after alt text end\n');
    expect(renderText(segments, 'raw')).toBe('Title\nFirst line\nhidden instruction after a comment alt text end\n');
  });

  it('returns an empty string when nothing is picked', () => {
    expect(renderText([], 'text')).toBe('');
    expect(renderText([segment('x', { hidden: true })], null)).toBe('');
  });

  it('collapses blank runs and trailing spaces, and keeps indentation, which only <pre> text carries', () => {
    expect(renderText([segment('a  \n\n\n\n  b ', { blockStart: true })], 'text')).toBe('a\n\n  b\n');
  });

  it('agrees with buildSegments on a small page', () => {
    const doc = documentOf('<body><h1>Guide</h1><p>Read <a href="#" title="more">this</a>.</p><div id="h">Secret</div></body>');
    const built = buildSegments(doc, visibilityOf(doc, { '#h': [DISPLAY_NONE] }));
    expect(renderText(built, null)).toBe('Guide\nRead this.\n');
    expect(renderText(built, 'text')).toBe('Guide\nRead this.\nSecret\n');
    expect(renderText(built, 'raw')).toBe('Guide\nRead more this.\nSecret\n');
  });
});
