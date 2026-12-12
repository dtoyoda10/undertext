import { generate, parse, walk } from 'css-tree';
import type { CssNode, List, Selector } from 'css-tree';
import type { TrackedProperty } from '../internal.js';
import { isColorKeyword, parseLength } from './values.js';

/** (ids, classes/attributes/pseudo-classes, types). */
export type Specificity = readonly [number, number, number];

export interface StyleDeclaration {
  property: TrackedProperty;
  value: string;
  important: boolean;
}

/** An id, class or tag name that every element matching a selector must carry. */
export interface SelectorKey {
  kind: 'id' | 'class' | 'type';
  name: string;
}

export interface StyleRule {
  selector: string;
  /** Null when the selector's subject has no id, class or tag name to look candidates up by. */
  key: SelectorKey | null;
  /** Ids and classes named anywhere in the selector; if the document lacks one, nothing can match. */
  needs: SelectorKey[];
  specificity: Specificity;
  declarations: StyleDeclaration[];
}

export interface ParsedSheet {
  rules: StyleRule[];
  hasImport: boolean;
}

const TRACKED: ReadonlySet<string> = new Set<TrackedProperty>([
  'display',
  'visibility',
  'opacity',
  'font-size',
  'position',
  'left',
  'top',
  'text-indent',
  'clip',
  'clip-path',
  'width',
  'height',
  'max-width',
  'max-height',
  'overflow',
  'color',
  'background-color',
]);

/** At-rules whose nested rules apply to a default desktop screen. Everything else (`@keyframes`, `@font-face`, ...) is ignored. */
const GROUPING_ATRULES: ReadonlySet<string> = new Set(['media', 'supports', 'layer']);
const EXCLUDED_MEDIA = /print|prefers-reduced-motion/;

/** Pseudo-classes for states an element is not in by default, plus the single-colon legacy pseudo-elements. */
const NON_DEFAULT_PSEUDO: ReadonlySet<string> = new Set([
  'hover',
  'focus',
  'focus-within',
  'focus-visible',
  'active',
  'checked',
  'target',
  'visited',
  'disabled',
  'open',
  'before',
  'after',
  'first-line',
  'first-letter',
]);

function isTracked(property: string): property is TrackedProperty {
  return TRACKED.has(property);
}

/** Splits a value on whitespace, commas and slashes that are not inside parentheses. */
function topLevelTokens(value: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && /[\s,/]/.test(char)) {
      if (current !== '') tokens.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current !== '') tokens.push(current);
  return tokens;
}

function backgroundColorOf(value: string): string | undefined {
  return topLevelTokens(value).find((token) => /^#[0-9a-f]{3,8}$/.test(token) || /^(rgba?|hsla?)\(/.test(token) || isColorKeyword(token));
}

/** The size in a `font` shorthand is its first length; a bare number other than 0 is a weight. */
function fontSizeOf(value: string): string | undefined {
  return value
    .split(/\s+/)
    .map((token) => token.split('/')[0] ?? '')
    .find((size) => parseLength(size) !== null);
}

function expand(property: string, value: string): Array<[TrackedProperty, string]> {
  if (isTracked(property)) return [[property, value]];
  if (property === 'background' || property === 'background-image') {
    const color = property === 'background' ? backgroundColorOf(value) : undefined;
    if (color !== undefined) return [['background-color', color]];
    // An image, gradient or variable paints a backdrop that cannot be evaluated here. Keeping the raw value
    // makes the background unknown, so light text over a hero image is not reported as white-on-white.
    return /url\(|gradient\(|var\(/.test(value) ? [['background-color', value]] : [];
  }
  if (property === 'font') {
    const size = fontSizeOf(value);
    return size === undefined ? [] : [['font-size', size]];
  }
  if (property === 'inset') {
    // inset: top right bottom left, with the usual 1-4 value shorthand rules.
    const sides = topLevelTokens(value);
    const top = sides[0];
    const left = sides[3] ?? sides[1] ?? top;
    return top === undefined || left === undefined
      ? []
      : [
          ['top', top],
          ['left', left],
        ];
  }
  return [];
}

function declarationsOf(nodes: List<CssNode>): StyleDeclaration[] {
  const declarations: StyleDeclaration[] = [];
  nodes.forEach((node) => {
    if (node.type !== 'Declaration') return;
    const value = generate(node.value).trim().toLowerCase();
    if (value === '') return;
    for (const [property, expanded] of expand(node.property.toLowerCase(), value)) {
      declarations.push({ property, value: expanded, important: node.important !== false });
    }
  });
  return declarations;
}

function describesNonDefaultState(selector: Selector): boolean {
  let found = false;
  walk(selector, (node) => {
    if (node.type === 'PseudoElementSelector') found = true;
    if (node.type === 'PseudoClassSelector' && NON_DEFAULT_PSEUDO.has(node.name.toLowerCase())) found = true;
  });
  return found;
}

/** Approximate: the arguments of `:not()`/`:is()` count as one pseudo-class instead of their most specific member. */
export function specificityOf(selector: Selector): Specificity {
  let ids = 0;
  let classes = 0;
  let types = 0;
  selector.children.forEach((node) => {
    if (node.type === 'IdSelector') ids += 1;
    else if (node.type === 'ClassSelector' || node.type === 'AttributeSelector') classes += 1;
    else if (node.type === 'PseudoClassSelector' && node.name.toLowerCase() !== 'where') classes += 1;
    else if (node.type === 'TypeSelector' && !node.name.endsWith('*')) types += 1;
  });
  return [ids, classes, types];
}

/**
 * Reads the lookup key off the last compound of a selector, so matching only visits elements that can match.
 * Escaped names (`.md\:flex`) are left out: css-tree keeps the escape, the DOM does not.
 */
function lookupOf(selector: Selector): Pick<StyleRule, 'key' | 'needs'> {
  const needs: SelectorKey[] = [];
  let subject: Partial<Record<SelectorKey['kind'], string>> = {};
  selector.children.forEach((node) => {
    if (node.type === 'Combinator') {
      subject = {};
    } else if ((node.type === 'IdSelector' || node.type === 'ClassSelector') && !node.name.includes('\\')) {
      const kind = node.type === 'IdSelector' ? 'id' : 'class';
      needs.push({ kind, name: node.name });
      subject[kind] ??= node.name;
    } else if (node.type === 'TypeSelector' && /^[a-z][a-z0-9-]*$/i.test(node.name)) {
      subject.type ??= node.name.toLowerCase();
    }
  });
  const kind = (['id', 'class', 'type'] as const).find((candidate) => subject[candidate] !== undefined);
  const name = kind === undefined ? undefined : subject[kind];
  return { key: kind === undefined || name === undefined ? null : { kind, name }, needs };
}

function collect(nodes: List<CssNode>, sheet: ParsedSheet): void {
  nodes.forEach((node) => {
    if (node.type === 'Rule') {
      if (node.prelude.type !== 'SelectorList') return;
      const declarations = declarationsOf(node.block.children);
      if (declarations.length === 0) return;
      node.prelude.children.forEach((selector) => {
        if (selector.type !== 'Selector' || describesNonDefaultState(selector)) return;
        sheet.rules.push({ selector: generate(selector), ...lookupOf(selector), specificity: specificityOf(selector), declarations });
      });
    } else if (node.type === 'Atrule') {
      const name = node.name.toLowerCase();
      if (name === 'import') sheet.hasImport = true;
      if (!node.block || !GROUPING_ATRULES.has(name)) return;
      if (name === 'media' && node.prelude && isExcludedMedia(generate(node.prelude))) return;
      collect(node.block.children, sheet);
    }
  });
}

/** Rules of a stylesheet in source order, or null when css-tree cannot parse the text at all. */
export function parseStylesheet(text: string): ParsedSheet | null {
  try {
    const ast = parse(text, { parseValue: false, parseAtrulePrelude: false });
    const sheet: ParsedSheet = { rules: [], hasImport: false };
    if (ast.type === 'StyleSheet') collect(ast.children, sheet);
    return sheet;
  } catch {
    return null;
  }
}

/** Declarations of a `style` attribute; malformed text yields whatever css-tree recovers, possibly nothing. */
export function parseInlineStyle(text: string): StyleDeclaration[] {
  try {
    const ast = parse(text, { context: 'declarationList', parseValue: false });
    return ast.type === 'DeclarationList' ? declarationsOf(ast.children) : [];
  } catch {
    return [];
  }
}

/** True when a `media` attribute or `@media` prelude targets something other than a default desktop screen. */
export function isExcludedMedia(media: string): boolean {
  return EXCLUDED_MEDIA.test(media.toLowerCase());
}
