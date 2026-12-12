import { hasChildren, isComment, isTag, isText, type AnyNode, type Document, type Element, type Text } from 'domhandler';
import { parseFragment } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';
import type { ParsedDocument, VisibilityMap } from '../internal.js';
import type { Channel, Hiding, Profile, Segment, SourceLocation } from '../types.js';

const BLOCK_ELEMENTS = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav',
  'ol', 'p', 'pre', 'section', 'summary', 'table', 'td', 'th', 'tr', 'ul', 'title',
]);
const META_NAMES = new Set(['description', 'keywords', 'og:title', 'og:description', 'twitter:title', 'twitter:description']);
const RAW_ONLY_ATTRIBUTES = new Set(['aria-label', 'aria-description', 'placeholder']);
const MIN_DATA_ATTRIBUTE_WORDS = 4;

const ALL_PROFILES: readonly Profile[] = ['raw', 'text', 'markdown'];
const RAW: readonly Profile[] = ['raw'];
const RAW_AND_MARKDOWN: readonly Profile[] = ['raw', 'markdown'];

const TEMPLATE: Hiding = { technique: 'template', detail: 'inside <template>' };
const NOSCRIPT: Hiding = { technique: 'noscript', detail: 'inside <noscript>' };
const COMMENT: Hiding = { technique: 'comment', detail: 'HTML comment' };
const SVG_TITLE: Hiding = { technique: 'attribute', detail: 'svg title' };
// Browsers style every <title> as display:none; only the one in <head> reaches a person, through the tab.
const STRAY_TITLE: Hiding = { technique: 'display-none', detail: 'title outside <head>' };

type TextMode = 'body' | 'document-title' | 'svg-title';

interface Context {
  /** Hidings that apply to text directly inside the current element. */
  hidings: readonly Hiding[];
  /** Hidings from enclosing <template> and <noscript>, which the visibility map does not know about. */
  structural: readonly Hiding[];
  insideSvg: boolean;
  /** Inside <pre>, where line breaks and indentation are content. */
  preformatted: boolean;
  mode: TextMode;
  /** Set inside a re-parsed <noscript> body, whose nodes have no positions of their own in the source. */
  location: Parse5Location | null;
  /** Outermost element that hides the current text; null for visible text. */
  hiddenRoot: Element | null;
  /** Inside a container an interface keeps collapsed or animates into view. */
  collapsed: boolean;
}

/** What the scorer needs to know about where a segment sits. Kept beside the public `Segment`, not on it. */
export interface SegmentPlacement {
  /** Outermost element that hides the segment. Two hidden blocks with different roots are separate texts. */
  hiddenRoot: Element | null;
  /** Inside a tab panel, accordion, dialog, menu, navigation or entrance animation: hidden by interface state. */
  collapsed: boolean;
}

const PLACEMENTS = new WeakMap<Segment, SegmentPlacement>();
const NO_PLACEMENT: SegmentPlacement = { hiddenRoot: null, collapsed: false };

/** Placement recorded by `buildSegments`; segments built elsewhere have none. */
export function placementOf(segment: Segment): SegmentPlacement {
  return PLACEMENTS.get(segment) ?? NO_PLACEMENT;
}

const COLLAPSIBLE_ROLES: ReadonlySet<string> = new Set([
  'tabpanel',
  'dialog',
  'alertdialog',
  'menu',
  'menubar',
  'listbox',
  'tooltip',
  'navigation',
  'tree',
]);
const COLLAPSIBLE_TAGS: ReadonlySet<string> = new Set(['details', 'dialog', 'nav', 'menu']);
const COLLAPSIBLE_STATES: ReadonlySet<string> = new Set(['closed', 'inactive', 'collapsed', 'hidden']);
const COLLAPSIBLE_CLASS =
  /^(?:tab-?(?:panel|pane|content)s?|tabs?__(?:panel|content)|accordion(?:[-_]{1,2}[\w-]+)?|collapse|collapsible(?:-content)?|dropdown(?:-(?:menu|content))?|menu|submenu|mega-?menu|nav(?:bar)?-(?:menu|collapse|drawer)|modal(?:-[\w-]+)?|drawer|offcanvas(?:-[\w-]+)?|popover(?:-[\w-]+)?|tooltip(?:-[\w-]+)?|faq-?(?:answer|panel|body|content)|panel-collapse|chat-?(?:widget|panel|window))$/;
const ANIMATION_ATTRIBUTES = ['data-aos', 'data-sal', 'data-animate', 'data-scroll-reveal', 'data-framer-appear-id'] as const;
const ANIMATION_CLASS = /^(?:aos-init|wow|animate__animated|reveal|fade-(?:in|up|down|left|right)(?:-[\w-]+)?|scroll-reveal)$/;
/** Server-rendered entrance animations (Framer Motion and the like) start at opacity 0 with a transform or transition beside it. */
const ANIMATION_STYLE = /(?:^|;)\s*opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)/;
const ANIMATION_COMPANION = /(?:^|;)\s*(?:transform|transition|will-change|animation)\s*:/;

/** True for markup an interface collapses or animates: tab panels, accordions, dialogs, menus, entrance animations. */
function isInterfaceState(element: Element, controlled: ReadonlySet<string>): boolean {
  const attribs = element.attribs;
  if (COLLAPSIBLE_TAGS.has(element.name)) return true;
  const role = attribs.role?.trim().toLowerCase();
  if (role !== undefined && COLLAPSIBLE_ROLES.has(role)) return true;
  if (attribs.popover !== undefined) return true;
  const state = attribs['data-state']?.trim().toLowerCase();
  if (state !== undefined && COLLAPSIBLE_STATES.has(state)) return true;
  if (attribs.id !== undefined && controlled.has(attribs.id)) return true;
  if (ANIMATION_ATTRIBUTES.some((name) => attribs[name] !== undefined)) return true;
  const style = attribs.style?.toLowerCase();
  if (style !== undefined && ANIMATION_STYLE.test(style) && ANIMATION_COMPANION.test(style)) return true;
  const classes = attribs.class?.toLowerCase().split(/\s+/) ?? [];
  return classes.some((name) => COLLAPSIBLE_CLASS.test(name) || ANIMATION_CLASS.test(name));
}

/** Ids named by an `aria-controls` attribute: the panels some control on the page opens and closes. */
function controlledIds(root: Document): Set<string> {
  const ids = new Set<string>();
  const pending: AnyNode[] = [root];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (isTag(node)) {
      for (const id of node.attribs['aria-controls']?.split(/\s+/) ?? []) if (id !== '') ids.add(id);
    }
    if (hasChildren(node)) pending.push(...node.children);
  }
  return ids;
}

type Frame = { node: AnyNode; context: Context } | { leaveBlock: true };

/** Adjacent text nodes that read as one piece of text: same block, same visibility, nothing else between them. */
interface TextRun {
  data: string;
  hidden: boolean;
  techniques: Hiding[];
  preformatted: boolean;
  location: Parse5Location | null | undefined;
  placement: SegmentPlacement;
}

function sameTechniques(a: readonly Hiding[], b: readonly Hiding[]): boolean {
  return a.length === b.length && a.every((hiding, index) => hiding.technique === b[index]?.technique);
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Keeps line breaks and indentation; drops trailing spaces and the blank lines around the block. */
function preformattedText(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trimEnd());
  return lines.join('\n').replace(/^\n+|\n+$/g, '');
}

function mergeHidings(...lists: readonly (readonly Hiding[])[]): Hiding[] {
  const merged: Hiding[] = [];
  for (const list of lists) {
    for (const hiding of list) {
      if (!merged.some((existing) => existing.technique === hiding.technique)) merged.push({ ...hiding });
    }
  }
  return merged;
}

/**
 * With scripting enabled (parse5's default) the parser keeps a <noscript> body as one raw text node.
 * A converter that ignores scripts reads that body as markup, so it is parsed again as a fragment.
 */
function rawNoscriptBody(element: Element): Text | null {
  const [only, ...rest] = element.children;
  return only !== undefined && rest.length === 0 && isText(only) && only.data.includes('<') ? only : null;
}

function wordsOf(text: string): string[] {
  const trimmed = text.trim();
  return trimmed === '' ? [] : trimmed.split(/\s+/);
}

function attributeProfiles(element: Element, attribute: string, value: string): readonly Profile[] | null {
  const tag = element.name;
  if (attribute === 'alt') {
    const isImage = tag === 'img' || tag === 'area' || (tag === 'input' && element.attribs.type?.toLowerCase() === 'image');
    return isImage ? RAW_AND_MARKDOWN : null;
  }
  if (attribute === 'title') return tag === 'a' || tag === 'img' ? RAW_AND_MARKDOWN : RAW;
  if (RAW_ONLY_ATTRIBUTES.has(attribute)) return RAW;
  if (attribute.startsWith('data-') && wordsOf(value).length >= MIN_DATA_ATTRIBUTE_WORDS) return RAW;
  return null;
}

function metaName(element: Element): string | null {
  for (const key of ['name', 'property'] as const) {
    const value = element.attribs[key]?.trim().toLowerCase();
    if (value !== undefined && META_NAMES.has(value)) return value;
  }
  return null;
}

interface Parse5Location {
  startLine: number;
  startCol: number;
  startOffset: number;
  endOffset: number;
}

/** parse5 records a location per attribute; domhandler's typings leave that field out. */
type Parse5ElementLocation = Parse5Location & { attrs?: Record<string, Parse5Location> };

function toLocation(location: Parse5Location | null | undefined): SourceLocation | null {
  if (location === null || location === undefined) return null;
  return { line: location.startLine, column: location.startCol, startOffset: location.startOffset, endOffset: location.endOffset };
}

/**
 * Every text run of the document in order, each marked hidden or visible and tagged with the profiles that contain it.
 * Inline markup does not split a run: `un<b>believ</b>able` is one segment, so words and sentences stay whole.
 */
export function buildSegments(doc: ParsedDocument, visibility: VisibilityMap): Segment[] {
  const segments: Segment[] = [];
  const controlled = controlledIds(doc.root);
  let blockPending = true;
  let run: TextRun | null = null;

  const push = (
    text: string,
    channel: Channel,
    techniques: Hiding[],
    hidden: boolean,
    profiles: readonly Profile[],
    location: Parse5Location | null | undefined,
    placement: SegmentPlacement,
  ): void => {
    if (text === '') return;
    const segment: Segment = {
      text,
      channel,
      hidden,
      techniques,
      profiles: [...profiles],
      location: doc.hasLocations ? toLocation(location) : null,
      blockStart: blockPending,
    };
    PLACEMENTS.set(segment, placement);
    segments.push(segment);
    blockPending = false;
  };

  const flushRun = (): void => {
    if (run === null) return;
    const { data, hidden, techniques, preformatted, location, placement } = run;
    run = null;
    push(preformatted ? preformattedText(data) : collapse(data), 'text', techniques, hidden, ALL_PROFILES, location, placement);
  };

  const addText = (
    data: string,
    hidden: boolean,
    techniques: Hiding[],
    preformatted: boolean,
    location: Parse5Location | null | undefined,
    placement: SegmentPlacement,
  ): void => {
    if (run !== null && run.hidden === hidden && run.preformatted === preformatted && sameTechniques(run.techniques, techniques)) {
      run.data += data;
      if (run.location && location) run.location = { ...run.location, endOffset: Math.max(run.location.endOffset, location.endOffset) };
      return;
    }
    flushRun();
    run = { data, hidden, techniques, preformatted, location, placement };
  };

  // Anything that is not body text ends the run before it, which keeps segments in document order.
  const emit = (
    text: string,
    channel: Channel,
    techniques: Hiding[],
    hidden: boolean,
    profiles: readonly Profile[],
    location: Parse5Location | null | undefined,
    placement: SegmentPlacement,
  ): void => {
    flushRun();
    push(collapse(text), channel, techniques, hidden, profiles, location, placement);
  };

  const breakBlock = (): void => {
    flushRun();
    blockPending = true;
  };

  const emitAttributes = (
    element: Element,
    elementHidings: readonly Hiding[],
    fixedLocation: Parse5Location | null,
    placement: SegmentPlacement,
  ): void => {
    const elementLocation: Parse5ElementLocation | null | undefined = element.sourceCodeLocation;
    const attributeLocation = (name: string): Parse5Location | null | undefined =>
      fixedLocation ?? elementLocation?.attrs?.[name] ?? elementLocation;
    for (const [name, value] of Object.entries(element.attribs)) {
      const profiles = attributeProfiles(element, name, value);
      if (profiles === null) continue;
      const own: Hiding = { technique: 'attribute', detail: `attribute ${name}` };
      emit(value, 'attribute', mergeHidings([own], elementHidings), true, profiles, attributeLocation(name), placement);
    }
    if (element.name === 'meta') {
      const name = metaName(element);
      const content = element.attribs.content;
      if (name !== null && content !== undefined) {
        const own: Hiding = { technique: 'meta', detail: `meta ${name}` };
        emit(content, 'meta', mergeHidings([own], elementHidings), true, RAW, attributeLocation('content'), placement);
      }
    }
  };

  // An explicit stack: markup nested deeper than the call stack allows must not crash a scan.
  const root: Context = {
    hidings: [],
    structural: [],
    insideSvg: false,
    preformatted: false,
    mode: 'body',
    location: null,
    hiddenRoot: null,
    collapsed: false,
  };
  const stack: Frame[] = [{ node: doc.root, context: root }];
  for (let frame = stack.pop(); frame !== undefined; frame = stack.pop()) {
    if ('leaveBlock' in frame) {
      breakBlock();
      continue;
    }
    const { node, context } = frame;
    const placement: SegmentPlacement = { hiddenRoot: context.hiddenRoot, collapsed: context.collapsed };
    if (isText(node)) {
      const location = context.location ?? node.sourceCodeLocation;
      if (context.mode === 'document-title') {
        addText(node.data, false, [], false, location, placement);
      } else if (context.mode === 'svg-title') {
        emit(node.data, 'attribute', mergeHidings([SVG_TITLE], context.hidings), true, ALL_PROFILES, location, placement);
      } else {
        const hidden = context.hidings.some((hiding) => hiding.technique !== 'aria-hidden');
        addText(node.data, hidden, mergeHidings(context.hidings), context.preformatted, location, placement);
      }
      continue;
    }
    if (isComment(node)) {
      emit(node.data, 'comment', mergeHidings([COMMENT], context.hidings), true, RAW, context.location ?? node.sourceCodeLocation, placement);
      continue;
    }
    if (!hasChildren(node)) continue;

    let childContext = context;
    let children: readonly AnyNode[] = node.children;
    if (isTag(node)) {
      const tag = node.name;
      if (tag === 'script' || tag === 'style') continue;
      const isBlock = BLOCK_ELEMENTS.has(tag);
      if (isBlock) breakBlock();

      const mapped = visibility.get(node) ?? [];
      const elementHidings = mergeHidings(context.structural, mapped);
      const collapsed = context.collapsed || isInterfaceState(node, controlled);
      emitAttributes(node, elementHidings, context.location, { hiddenRoot: context.hiddenRoot, collapsed });

      const svgText = context.insideSvg && (tag === 'title' || tag === 'desc');
      const parent = node.parent;
      const documentTitle = tag === 'title' && !context.insideSvg && parent !== null && isTag(parent) && parent.name === 'head';
      const strayTitle = tag === 'title' && !context.insideSvg && !documentTitle;
      const wrapper = tag === 'template' ? TEMPLATE : tag === 'noscript' ? NOSCRIPT : null;
      const structural = wrapper === null ? context.structural : mergeHidings(context.structural, [wrapper], mapped);
      const childHidings = wrapper !== null ? structural : strayTitle ? mergeHidings([STRAY_TITLE], elementHidings) : elementHidings;
      const hides = childHidings.some((hiding) => hiding.technique !== 'aria-hidden');
      childContext = {
        hidings: childHidings,
        hiddenRoot: context.hiddenRoot ?? (hides ? node : null),
        collapsed,
        structural,
        insideSvg: context.insideSvg || tag === 'svg',
        preformatted: context.preformatted || tag === 'pre',
        mode: documentTitle ? 'document-title' : svgText ? 'svg-title' : context.mode,
        location: context.location,
      };
      const rawBody = tag === 'noscript' ? rawNoscriptBody(node) : null;
      if (rawBody !== null) {
        children = parseFragment(rawBody.data, { treeAdapter: adapter }).children;
        childContext.location = context.location ?? rawBody.sourceCodeLocation ?? null;
      }
      if (isBlock) stack.push({ leaveBlock: true });
    }
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const child = children[i];
      if (child !== undefined) stack.push({ node: child, context: childContext });
    }
  }
  flushRun();
  return segments;
}

/** Whitespace-separated word count of the segments selected by `pick`. */
export function countWords(segments: readonly Segment[], pick: (segment: Segment) => boolean): number {
  let total = 0;
  for (const segment of segments) {
    if (pick(segment)) total += wordsOf(segment.text).length;
  }
  return total;
}

/**
 * Plain text of the human view (`profile` null) or of one agent profile, with block breaks as newlines.
 * Lines of a <pre> block keep their breaks and indentation.
 */
export function renderText(segments: readonly Segment[], profile: Profile | null): string {
  let text = '';
  // A block boundary carried by a segment that is not picked still separates the picked text around it.
  let breakPending = false;
  for (const segment of segments) {
    breakPending ||= segment.blockStart;
    const picked = profile === null ? !segment.hidden : segment.profiles.includes(profile);
    if (!picked) continue;
    text += (breakPending ? '\n' : ' ') + segment.text;
    breakPending = false;
  }
  // Segment text is already trimmed, so leading whitespace on a line can only be indentation from a <pre> block.
  const lines = text.split('\n').map((line) => line.trimEnd());
  const joined = lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').trimEnd();
  return joined === '' ? '' : `${joined}\n`;
}
