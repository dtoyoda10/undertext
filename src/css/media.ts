/** Decides whether a media query applies on the screen undertext assumes: a desktop browser window. */
import { parseLength, toPixels } from './values.js';

/** Layout viewport width the width features are compared against. */
export const DESKTOP_VIEWPORT_WIDTH = 1280;

/** Null when the query uses a feature this module has no fixed answer for. */
type Verdict = boolean | null;

const WIDTH_FEATURES: ReadonlySet<string> = new Set(['width', 'device-width']);

/** Splits on separators that are not inside parentheses, so `(min-width: 1px)` stays one piece. */
function splitOutsideParens(text: string, separator: RegExp): string[] {
  const pieces: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if (char === '(') depth += 1;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && separator.test(char)) {
      pieces.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  pieces.push(current);
  return pieces;
}

function words(text: string): string[] {
  return splitOutsideParens(text, /\s/).filter((piece) => piece !== '');
}

function pixels(operand: string): number | null {
  if (WIDTH_FEATURES.has(operand)) return DESKTOP_VIEWPORT_WIDTH;
  const length = parseLength(operand);
  return length === null ? null : toPixels(length);
}

function compare(left: number, operator: string, right: number): boolean {
  if (operator === '<') return left < right;
  if (operator === '<=') return left <= right;
  if (operator === '>') return left > right;
  if (operator === '>=') return left >= right;
  return left === right;
}

function evaluateFeature(feature: string): Verdict {
  const bounded = /^(min-|max-)?(?:device-)?width\s*:\s*(\S+)$/.exec(feature);
  if (bounded) {
    const bound = pixels(bounded[2] ?? '');
    if (bound === null) return null;
    if (bounded[1] === 'min-') return DESKTOP_VIEWPORT_WIDTH >= bound;
    if (bounded[1] === 'max-') return DESKTOP_VIEWPORT_WIDTH <= bound;
    return DESKTOP_VIEWPORT_WIDTH === bound;
  }
  // Range syntax: `width < 600px`, `400px <= width <= 700px`.
  const range = feature.split(/\s*(<=|>=|<|>|=)\s*/);
  if (range.length >= 3 && range.some((operand) => WIDTH_FEATURES.has(operand))) {
    for (let index = 1; index < range.length; index += 2) {
      const left = pixels(range[index - 1] ?? '');
      const right = pixels(range[index + 1] ?? '');
      if (left === null || right === null) return null;
      if (!compare(left, range[index] ?? '', right)) return false;
    }
    return true;
  }
  if (feature.startsWith('prefers-reduced-motion')) return /:\s*no-preference$/.test(feature);
  return null;
}

function evaluateTerm(term: string): Verdict {
  if (term.startsWith('(') && term.endsWith(')')) {
    const inner = term.slice(1, -1).trim();
    return inner.startsWith('(') || inner.startsWith('not ') ? evaluateCondition(words(inner)) : evaluateFeature(inner);
  }
  if (term === 'all' || term === 'screen') return true;
  // `print`, `speech` and the retired media types never describe a desktop screen.
  return /^[a-z-]+$/.test(term) ? false : null;
}

function evaluateCondition(terms: readonly string[]): Verdict {
  if (terms[0] === 'not') {
    const negated = evaluateCondition(terms.slice(1));
    return negated === null ? null : !negated;
  }
  const verdicts = terms.filter((term) => term !== 'and' && term !== 'or' && term !== 'only').map(evaluateTerm);
  if (terms.includes('or')) return verdicts.includes(true) ? true : verdicts.includes(null) ? null : false;
  return verdicts.includes(false) ? false : verdicts.includes(null) ? null : true;
}

/**
 * True unless a `media` attribute or `@media` prelude certainly does not apply on a desktop screen.
 * A query that cannot be decided (`prefers-color-scheme`, `min-height`, `calc()` lengths) counts as applying.
 */
export function matchesDesktopScreen(media: string): boolean {
  return splitOutsideParens(media.toLowerCase(), /,/).some((query) => evaluateCondition(words(query)) !== false);
}
