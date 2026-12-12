import { generate, ident, parse, walk } from 'css-tree';
import type { CssNode, List, Rule, Selector } from 'css-tree';
import type { TrackedProperty } from '../internal.js';
import { matchesDesktopScreen } from './media.js';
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

export type Combinator = ' ' | '>' | '+' | '~';

export interface SelectorPart {
  /** One compound selector, such as `div.note:not(.x)`. */
  compound: string;
  /** How this compound relates to the one before it; null for the first. */
  combinator: Combinator | null;
}

export interface StyleRule {
  /** The selector with nesting resolved; identical text means identical matches. */
  selector: string;
  parts: SelectorPart[];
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
  /** Selectors carrying tracked declarations that could not be turned into a rule. */
  unevaluated: number;
}

/** A compound selector as css-tree nodes, with the combinator that precedes it. */
interface Compound {
  nodes: CssNode[];
  combinator: Combinator | null;
}

type Chain = Compound[];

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

/** At-rules whose nested rules can apply to a desktop screen. Everything else (`@keyframes`, `@font-face`, ...) is ignored. */
const GROUPING_ATRULES: ReadonlySet<string> = new Set(['media', 'supports', 'layer']);

const COMBINATORS: ReadonlySet<string> = new Set<Combinator>([' ', '>', '+', '~']);

/** Bounds on what one selector may cost to match; anything beyond is reported as not evaluated instead of run. */
const MAX_COMPOUNDS = 32;
const MAX_COMBINATORS_IN_PSEUDO_CLASS = 2;
const MAX_NESTED_SELECTORS = 64;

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
  'invalid',
  'user-invalid',
  'indeterminate',
  'autofill',
  '-webkit-autofill',
  '-moz-focusring',
  'fullscreen',
  'modal',
  'popover-open',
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

/** Browsers read `\6e one` as `none`; comparing the escaped spelling would miss it. */
function unescape(text: string): string {
  return text.includes('\\') ? ident.decode(text) : text;
}

function declarationsOf(nodes: List<CssNode>): StyleDeclaration[] {
  const declarations: StyleDeclaration[] = [];
  nodes.forEach((node) => {
    if (node.type !== 'Declaration') return;
    const value = unescape(generate(node.value).replace(/\/\*[\s\S]*?\*\//g, ' '))
      .trim()
      .toLowerCase();
    if (value === '') return;
    for (const [property, expanded] of expand(unescape(node.property).toLowerCase(), value)) {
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
function specificityOf(chain: Chain): Specificity {
  let ids = 0;
  let classes = 0;
  let types = 0;
  for (const node of chain.flatMap((compound) => compound.nodes)) {
    if (node.type === 'IdSelector') ids += 1;
    else if (node.type === 'ClassSelector' || node.type === 'AttributeSelector') classes += 1;
    else if (node.type === 'PseudoClassSelector' && node.name.toLowerCase() !== 'where') classes += 1;
    else if (node.type === 'TypeSelector' && !node.name.endsWith('*')) types += 1;
  }
  return [ids, classes, types];
}

/**
 * Reads the lookup key off the last compound of a selector, so matching only visits elements that can match.
 * Escaped names (`.md\:flex`) are left out: css-tree keeps the escape, the DOM does not.
 */
function lookupOf(chain: Chain): Pick<StyleRule, 'key' | 'needs'> {
  const needs: SelectorKey[] = [];
  let subject: Partial<Record<SelectorKey['kind'], string>> = {};
  for (const compound of chain) {
    subject = {};
    for (const node of compound.nodes) {
      if ((node.type === 'IdSelector' || node.type === 'ClassSelector') && !node.name.includes('\\')) {
        const kind = node.type === 'IdSelector' ? 'id' : 'class';
        needs.push({ kind, name: node.name });
        subject[kind] ??= node.name;
      } else if (node.type === 'TypeSelector' && /^[a-z][a-z0-9-]*$/i.test(node.name)) {
        subject.type ??= node.name.toLowerCase();
      }
    }
  }
  const kind = (['id', 'class', 'type'] as const).find((candidate) => subject[candidate] !== undefined);
  const name = kind === undefined ? undefined : subject[kind];
  return { key: kind === undefined || name === undefined ? null : { kind, name }, needs };
}

function countNodes(root: CssNode, type: CssNode['type']): number {
  let count = 0;
  walk(root, (node) => {
    if (node.type === type) count += 1;
  });
  return count;
}

/** Splits a selector at its top-level combinators. A leading combinator (`> a`) stays on the first compound. */
function compoundsOf(selector: Selector): Chain | null {
  const chain: Chain = [];
  let combinator: Combinator | null = null;
  let nodes: CssNode[] = [];
  for (const node of selector.children.toArray()) {
    if (node.type !== 'Combinator') {
      nodes.push(node);
      continue;
    }
    if (!COMBINATORS.has(node.name) || (nodes.length === 0 && chain.length > 0)) return null;
    if (nodes.length > 0) chain.push({ nodes, combinator });
    combinator = node.name as Combinator;
    nodes = [];
  }
  if (nodes.length === 0) return null;
  chain.push({ nodes, combinator });
  return chain;
}

/**
 * Rewrites a selector of a nested rule against each selector of the enclosing rule: `.y` inside `section`
 * becomes `section .y`, `&.z` becomes `section.z`. Null when the `&` sits where a plain rewrite cannot express it.
 */
function resolveNesting(chain: Chain, parents: readonly Chain[] | null): Chain[] | null {
  const first = chain[0];
  if (first === undefined) return null;
  const holders = chain.filter((compound) => compound.nodes.some((node) => countNodes(node, 'NestingSelector') > 0));
  if (parents === null) return holders.length === 0 && first.combinator === null ? [chain] : null;
  const holder = holders[0];
  if (holder === undefined) {
    return parents.map((parent) => [...parent, { nodes: first.nodes, combinator: first.combinator ?? ' ' }, ...chain.slice(1)]);
  }
  const at = chain.indexOf(holder);
  const rest = holder.nodes.slice(1);
  const plain =
    holders.length === 1 &&
    holder.nodes[0]?.type === 'NestingSelector' &&
    rest.every((node) => node.type !== 'TypeSelector' && countNodes(node, 'NestingSelector') === 0) &&
    (at > 0 || holder.combinator === null);
  if (!plain) return null;
  return parents.map((parent) => [
    ...chain.slice(0, at),
    ...parent.map((compound, index) => ({
      nodes: index === parent.length - 1 ? [...compound.nodes, ...rest] : compound.nodes,
      combinator: index === 0 ? holder.combinator : compound.combinator,
    })),
    ...chain.slice(at + 1),
  ]);
}

/** css-select backtracks inside `:not()`, `:is()` and `:has()`, so combinators there are rationed. */
function isTooComplex(chain: Chain): boolean {
  return (
    chain.length > MAX_COMPOUNDS ||
    chain.some((compound) => compound.nodes.reduce((sum, node) => sum + countNodes(node, 'Combinator'), 0) > MAX_COMBINATORS_IN_PSEUDO_CLASS)
  );
}

function ruleOf(chain: Chain, declarations: StyleDeclaration[]): StyleRule {
  const parts = chain.map((compound) => ({ compound: compound.nodes.map((node) => generate(node)).join(''), combinator: compound.combinator }));
  return {
    selector: parts.map((part) => `${part.combinator ?? ''}${part.compound}`).join(''),
    parts,
    ...lookupOf(chain),
    specificity: specificityOf(chain),
    declarations,
  };
}

function selectorsOf(prelude: Rule['prelude'], nested: boolean): Selector[] | null {
  let list: CssNode = prelude;
  if (prelude.type === 'Raw') {
    // css-tree leaves a relative selector (`> .child`) unparsed; `&` spells out the parent it implies.
    if (!nested || !/^\s*[>+~]/.test(prelude.value)) return null;
    try {
      list = parse(`&${prelude.value}`, { context: 'selectorList' });
    } catch {
      return null;
    }
  }
  if (list.type !== 'SelectorList') return null;
  return list.children.toArray().filter((child): child is Selector => child.type === 'Selector');
}

function parseRules(text: string): List<CssNode> | null {
  const ast = parse(text, { parseValue: false, parseAtrulePrelude: false });
  return ast.type === 'StyleSheet' ? ast.children : null;
}

/** css-tree returns everything after the first nested rule of a block as one unparsed node. */
function isNestedText(node: CssNode): boolean {
  return node.type === 'Raw' && node.value.includes('{');
}

/** Declarations of a block apply to `chains`; rules nested in the block are resolved against them. */
function collectBlock(children: List<CssNode>, sheet: ParsedSheet, chains: readonly Chain[]): void {
  const declarations = declarationsOf(children);
  if (declarations.length > 0) for (const chain of chains) sheet.rules.push(ruleOf(chain, declarations));
  children.forEach((node) => {
    if (node.type === 'Rule' || node.type === 'Atrule') {
      collectNode(node, sheet, chains);
    } else if (node.type === 'Raw' && isNestedText(node)) {
      const nested = parseRules(node.value);
      if (nested === null) sheet.unevaluated += 1;
      else collect(nested, sheet, chains);
    }
  });
}

function collectRule(rule: Rule, sheet: ParsedSheet, parents: readonly Chain[] | null): void {
  const children = rule.block.children;
  const matters = declarationsOf(children).length > 0 || children.some((node) => node.type === 'Rule' || node.type === 'Atrule' || isNestedText(node));
  if (!matters) return;
  const selectors = selectorsOf(rule.prelude, parents !== null);
  if (selectors === null) {
    sheet.unevaluated += 1;
    return;
  }
  const chains: Chain[] = [];
  for (const selector of selectors) {
    if (describesNonDefaultState(selector)) continue;
    const compounds = compoundsOf(selector);
    const resolved = compounds === null ? null : resolveNesting(compounds, parents);
    if (resolved === null || resolved.some(isTooComplex)) sheet.unevaluated += 1;
    else chains.push(...resolved);
  }
  if (parents !== null && chains.length > MAX_NESTED_SELECTORS) {
    sheet.unevaluated += 1;
    return;
  }
  if (chains.length > 0) collectBlock(children, sheet, chains);
}

function collectNode(node: CssNode, sheet: ParsedSheet, parents: readonly Chain[] | null): void {
  if (node.type === 'Rule') {
    collectRule(node, sheet, parents);
  } else if (node.type === 'Atrule') {
    const name = node.name.toLowerCase();
    if (name === 'import') sheet.hasImport = true;
    if (!node.block || !GROUPING_ATRULES.has(name)) return;
    if (name === 'media' && node.prelude && isExcludedMedia(generate(node.prelude))) return;
    if (parents === null) collect(node.block.children, sheet, null);
    else collectBlock(node.block.children, sheet, parents);
  }
}

function collect(nodes: List<CssNode>, sheet: ParsedSheet, parents: readonly Chain[] | null): void {
  nodes.forEach((node) => collectNode(node, sheet, parents));
}

/** Rules of a stylesheet in source order, or null when css-tree cannot parse the text at all. */
export function parseStylesheet(text: string): ParsedSheet | null {
  try {
    const sheet: ParsedSheet = { rules: [], hasImport: false, unevaluated: 0 };
    const nodes = parseRules(text);
    if (nodes !== null) collect(nodes, sheet, null);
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

/** True when a `media` attribute or `@media` prelude does not apply on a desktop screen (print, phone widths, ...). */
export function isExcludedMedia(media: string): boolean {
  return !matchesDesktopScreen(media);
}
