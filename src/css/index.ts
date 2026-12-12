import { selectAll } from 'css-select';
import { isText } from 'domhandler';
import type { AnyNode, Element } from 'domhandler';
import type { DeclaredStyle, ParsedDocument, StyleOptions, StyleResolution, TrackedProperty } from '../internal.js';
import { MAX_LINKED_STYLESHEETS, STYLESHEET_FETCH_LIMITS } from '../types.js';
import type { Fetcher } from '../types.js';
import { chainMatcher } from './match.js';
import type { CompoundCache } from './match.js';
import { isExcludedMedia, parseInlineStyle, parseStylesheet } from './rules.js';
import type { SelectorKey, Specificity, StyleDeclaration, StyleRule } from './rules.js';

/** (important, inline, ids, classes, types): compared left to right; ties go to the later declaration. */
type Rank = readonly [number, number, number, number, number];

interface Winner {
  value: string;
  rank: Rank;
}

/** A stylesheet in document order: its text, or null when it could not be obtained. */
interface Sheet {
  label: string;
  text: string | null;
}

const INLINE_SPECIFICITY: Specificity = [0, 0, 0];

/** Wall-clock allowance for matching every selector of a document; a page must not be able to stall a scan. */
const MATCHING_BUDGET_MS = 10_000;
const DEADLINE_CHECK_INTERVAL = 64;

const UNSEEN_CONSEQUENCE = 'text hidden only by those is counted as visible';

function outranksOrTies(candidate: Rank, current: Rank): boolean {
  for (let index = 0; index < candidate.length; index += 1) {
    const difference = (candidate[index] ?? 0) - (current[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return true;
}

function select(selector: string, root: AnyNode): Element[] {
  try {
    return selectAll<AnyNode, Element>(selector, root);
  } catch {
    return [];
  }
}

/** Elements by id, class and tag name, so a selector is only tested against elements that can match it. */
interface ElementIndex {
  all: Element[];
  by: Record<SelectorKey['kind'], Map<string, Element[]>>;
}

function indexElements(root: AnyNode): ElementIndex {
  const index: ElementIndex = { all: select('*', root), by: { id: new Map(), class: new Map(), type: new Map() } };
  const add = (kind: SelectorKey['kind'], name: string, element: Element): void => {
    const bucket = index.by[kind].get(name);
    if (bucket) bucket.push(element);
    else index.by[kind].set(name, [element]);
  };
  for (const element of index.all) {
    add('type', element.name.toLowerCase(), element);
    if (element.attribs.id !== undefined) add('id', element.attribs.id, element);
    for (const token of new Set((element.attribs.class ?? '').split(/\s+/))) {
      if (token !== '') add('class', token, element);
    }
  }
  return index;
}

/** Elements matching the rule's selector, in document order; null when it cannot be evaluated (unsupported, or out of time). */
function matchSelector(rule: StyleRule, index: ElementIndex, compounds: CompoundCache, deadline: number): Element[] | null {
  if (rule.needs.some((need) => !index.by[need.kind].has(need.name))) return [];
  const candidates = rule.key === null ? index.all : (index.by[rule.key.kind].get(rule.key.name) ?? []);
  if (candidates.length === 0) return [];
  const matches = chainMatcher(rule.parts, compounds);
  if (matches === null) return null;
  const matched: Element[] = [];
  for (const [position, element] of candidates.entries()) {
    if (position % DEADLINE_CHECK_INTERVAL === 0 && Date.now() > deadline) return null;
    if (matches(element)) matched.push(element);
  }
  return matched;
}

function isStylesheetLink(element: Element): boolean {
  const rel = (element.attribs.rel ?? '').toLowerCase().split(/\s+/);
  return rel.includes('stylesheet') && !rel.includes('alternate') && (element.attribs.href ?? '').trim() !== '';
}

function plural(count: number): string {
  return `${count} linked stylesheet${count === 1 ? '' : 's'}`;
}

function resolveUrl(href: string, base: string): string | null {
  try {
    return new URL(href, base).href;
  } catch {
    return null;
  }
}

async function fetchSheet(url: string, fetcher: Fetcher, notes: string[]): Promise<string | null> {
  try {
    return (await fetcher(url, STYLESHEET_FETCH_LIMITS, 'stylesheet')).body;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const prefix = `cannot fetch ${url}: `;
    notes.push(`could not fetch stylesheet ${url}: ${message.startsWith(prefix) ? message.slice(prefix.length) : message}`);
    return null;
  }
}

/** `<style>` blocks and linked stylesheets in document order. Fetching happens concurrently; notes stay in document order. */
async function collectSheets(doc: ParsedDocument, options: StyleOptions, notes: string[]): Promise<Sheet[]> {
  const { fetcher, baseUrl } = options;
  const baseHref = select('base[href]', doc.root)[0]?.attribs.href;
  const base = baseUrl === undefined ? undefined : ((baseHref === undefined ? null : resolveUrl(baseHref, baseUrl)) ?? baseUrl);

  const pending: Array<Promise<Sheet>> = [];
  const fetchNotes: string[][] = [];
  let styleBlocks = 0;
  let linked = 0;
  let skipped = 0;

  for (const element of select('style, link', doc.root)) {
    if (isExcludedMedia(element.attribs.media ?? '')) continue;
    if (element.name === 'style') {
      styleBlocks += 1;
      const text = element.children.map((child) => (isText(child) ? child.data : '')).join('');
      pending.push(Promise.resolve({ label: `<style> block ${styleBlocks}`, text }));
    } else if (isStylesheetLink(element)) {
      const href = (element.attribs.href ?? '').trim();
      if (fetcher === undefined || base === undefined || linked >= MAX_LINKED_STYLESHEETS) {
        skipped += 1;
        continue;
      }
      linked += 1;
      const url = resolveUrl(href, base);
      const sheetNotes: string[] = [];
      fetchNotes.push(sheetNotes);
      if (url === null) {
        sheetNotes.push(`could not fetch stylesheet ${href}: invalid URL`);
      } else {
        pending.push(fetchSheet(url, fetcher, sheetNotes).then((text) => ({ label: url, text })));
      }
    }
  }

  const sheets = await Promise.all(pending);
  notes.push(...fetchNotes.flat());
  if (skipped > 0) {
    if (fetcher === undefined) notes.push(`skipped ${plural(skipped)} (not fetched)`);
    else if (base === undefined) notes.push(`skipped ${plural(skipped)} (no base URL)`);
    else notes.push(`skipped ${plural(skipped)} (limit ${MAX_LINKED_STYLESHEETS}): ${UNSEEN_CONSEQUENCE}`);
  }
  return sheets;
}

/**
 * Computes the winning declared value of each tracked property for every element that has one.
 * An approximation of the cascade: no inheritance, no `var()`, no `@import`, default desktop screen assumed.
 */
export async function resolveStyles(doc: ParsedDocument, options: StyleOptions): Promise<StyleResolution> {
  const notes: string[] = [];
  const winners = new Map<Element, Map<TrackedProperty, Winner>>();

  const apply = (element: Element, declarations: readonly StyleDeclaration[], inline: boolean, specificity: Specificity): void => {
    let properties = winners.get(element);
    if (!properties) {
      properties = new Map();
      winners.set(element, properties);
    }
    for (const declaration of declarations) {
      const rank: Rank = [declaration.important ? 1 : 0, inline ? 1 : 0, ...specificity];
      const current = properties.get(declaration.property);
      if (!current || outranksOrTies(rank, current.rank)) properties.set(declaration.property, { value: declaration.value, rank });
    }
  };

  const index = indexElements(doc.root);
  const matches = new Map<string, Element[] | null>();
  const compounds: CompoundCache = new Map();
  let sawImport = false;
  let unevaluated = 0;
  let outOfTime = false;
  const sheets = await collectSheets(doc, options, notes);
  const deadline = Date.now() + MATCHING_BUDGET_MS;
  for (const sheet of sheets) {
    if (sheet.text === null) continue;
    const parsed = parseStylesheet(sheet.text);
    if (!parsed) {
      notes.push(`could not parse stylesheet ${sheet.label}`);
      continue;
    }
    sawImport ||= parsed.hasImport;
    unevaluated += parsed.unevaluated;
    for (const rule of parsed.rules) {
      let elements = matches.get(rule.selector);
      if (elements === undefined) {
        elements = matchSelector(rule, index, compounds, deadline);
        matches.set(rule.selector, elements);
      }
      if (elements === null) {
        unevaluated += 1;
        outOfTime ||= Date.now() > deadline;
      } else {
        for (const element of elements) apply(element, rule.declarations, false, rule.specificity);
      }
    }
  }
  if (sawImport) notes.push('@import not followed');
  if (outOfTime) notes.push(`stopped evaluating style rules after ${MATCHING_BUDGET_MS / 1000} s`);
  if (unevaluated > 0) {
    notes.push(`${unevaluated} style ${unevaluated === 1 ? 'rule' : 'rules'} could not be evaluated: ${UNSEEN_CONSEQUENCE}`);
  }

  for (const element of select('[style]', doc.root)) {
    const declarations = parseInlineStyle(element.attribs.style ?? '');
    if (declarations.length > 0) apply(element, declarations, true, INLINE_SPECIFICITY);
  }

  const styles = new Map<Element, DeclaredStyle>();
  for (const [element, properties] of winners) {
    const style: DeclaredStyle = {};
    for (const [property, winner] of properties) style[property] = winner.value;
    styles.set(element, style);
  }
  return { styles, notes };
}
