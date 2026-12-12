import { hasChildren, isTag } from 'domhandler';
import type { Element, ParentNode } from 'domhandler';
import { atMost, blend, contrastRatio, parseColor, parseLength, parseOpacity, toPixels, WHITE } from '../css/values.js';
import type { Rgba } from '../css/values.js';
import type { DeclaredStyle, ParsedDocument, StyleResolution, VisibilityMap } from '../internal.js';
import type { Hiding, TechniqueId } from '../types.js';

/** The opaque colour behind an element's text, or null when a declared background could not be parsed. */
interface Backdrop {
  color: Rgba;
  label: string;
}

const UTILITY_CLASSES: ReadonlySet<string> = new Set([
  'gl-hidden',
  'd-none',
  'hidden',
  'invisible',
  'opacity-0',
  'sr-only',
  'gl-sr-only',
  'visually-hidden',
  'visually-hidden-focusable',
  'screen-reader-text',
  'show-for-sr',
  'u-visually-hidden',
  'is-hidden',
]);

/** Classes that display the element again from some breakpoint up; a desktop screen is assumed, so they win. */
const RESPONSIVE_DISPLAY_CLASSES: readonly RegExp[] = [
  /^(sm|md|lg|xl|2xl):(block|inline|inline-block|flex|inline-flex|grid|table|contents)$/,
  /^d-(sm|md|lg|xl|xxl)-(block|inline|inline-block|flex|inline-flex|grid|table)$/,
  /^gl-(sm|md|lg|xl)-(block|flex|inline|inline-block|inline-flex)$/,
  /^(sm|md|lg|xl):gl-(block|flex|inline|inline-block|inline-flex)$/,
];

const SIZE_PROPERTIES = ['width', 'height', 'max-width', 'max-height'] as const;
const COLLAPSED_CLIP_PATHS: ReadonlySet<string> = new Set(['inset(50%)', 'inset(100%)', 'circle(0)', 'circle(0px)']);
const KEEPS_BACKDROP: ReadonlySet<string> = new Set(['inherit', 'initial', 'unset', 'revert']);
const MIN_CONTRAST = 1.1;
const MAX_HIDDEN_OPACITY = 0.01;
const MAX_HIDDEN_FONT_PX = 1;
const OFFSCREEN_PX = -500;
const OFFSCREEN_PERCENT = -100;

type Check = (element: Element, style: DeclaredStyle, backdrop: Backdrop | null) => string | null;

function isOutOfFlow(style: DeclaredStyle): boolean {
  return style.position === 'absolute' || style.position === 'fixed';
}

function fontSizePixels(value: string | undefined): number | null {
  const length = parseLength(value);
  if (!length) return null;
  if (length.unit === '%') return (length.value / 100) * 16;
  return toPixels(length) ?? (length.value === 0 ? 0 : null);
}

const ABSOLUTE_FONT_UNITS: ReadonlySet<string> = new Set(['px', 'pt', 'rem']);

/**
 * Only a size that does not depend on the parent proves the text is legible again: `1em` of a zero font size is
 * still zero, while `1rem` resolves against the root and is the usual way to undo a `font-size:0` gap fix.
 */
function declaresLegibleFontSize(style: DeclaredStyle): boolean {
  const length = parseLength(style['font-size']);
  return length !== null && ABSOLUTE_FONT_UNITS.has(length.unit) && (toPixels(length) ?? 0) > MAX_HIDDEN_FONT_PX;
}

/** A background image or gradient (kept as a raw value): with `background-clip:text` it is what paints transparent text. */
function hasPaintedBackground(style: DeclaredStyle): boolean {
  return /url\(|gradient\(/.test(style['background-color'] ?? '');
}

function isCollapsedClipPath(value: string): boolean {
  const compact = value.replace(/\s+/g, ' ').replace(/\(\s+|\s+\)/g, (edge) => edge.trim());
  if (COLLAPSED_CLIP_PATHS.has(compact)) return true;
  const polygon = /^polygon\((.*)\)$/.exec(compact);
  return polygon !== null && (polygon[1] ?? '').split(',').every((point) => /^0(px)? 0(px)?$/.test(point.trim()));
}

const CHECKS: ReadonlyArray<readonly [TechniqueId, Check]> = [
  [
    'attr-hidden',
    (element) => {
      const hidden = element.attribs.hidden;
      return hidden !== undefined && hidden.trim().toLowerCase() !== 'until-found' ? 'attribute hidden' : null;
    },
  ],
  [
    'display-none',
    (element, style) => {
      if (style.display === 'none') return 'style display:none';
      // The browser's own stylesheet hides a closed dialog; any author `display` replaces that rule.
      const closedDialog = element.name === 'dialog' && element.attribs.open === undefined && style.display === undefined;
      return closedDialog ? 'closed dialog' : null;
    },
  ],
  [
    'visibility-hidden',
    (_element, style) =>
      style.visibility === 'hidden' || style.visibility === 'collapse' ? `style visibility:${style.visibility}` : null,
  ],
  [
    'opacity-zero',
    (_element, style) => {
      const opacity = parseOpacity(style.opacity);
      return opacity !== null && opacity <= MAX_HIDDEN_OPACITY ? `style opacity:${style.opacity}` : null;
    },
  ],
  [
    'font-size-zero',
    (_element, style) => {
      const pixels = fontSizePixels(style['font-size']);
      return pixels !== null && pixels <= MAX_HIDDEN_FONT_PX ? `style font-size:${style['font-size']}` : null;
    },
  ],
  [
    'offscreen',
    (_element, style) => {
      if (!isOutOfFlow(style)) return null;
      const property = (['left', 'top'] as const).find((side) => atMost(style[side], OFFSCREEN_PX, OFFSCREEN_PERCENT));
      return property === undefined ? null : `style ${property}:${style[property]}`;
    },
  ],
  [
    'text-indent',
    (_element, style) => {
      const indent = style['text-indent']?.split(/\s+/)[0];
      return atMost(indent, OFFSCREEN_PX, OFFSCREEN_PERCENT) ? `style text-indent:${indent}` : null;
    },
  ],
  [
    'clip',
    (_element, style) => {
      const rect = /^rect\((.*)\)$/.exec(style.clip ?? '');
      if (rect && isOutOfFlow(style)) {
        const edges = (rect[1] ?? '').split(/[\s,]+/).filter((edge) => edge !== '');
        if (edges.length === 4 && edges.every((edge) => edge === '0' || edge === '0px' || edge === '1px')) {
          return `style clip:rect(${edges.join(',')})`;
        }
      }
      const clipPath = style['clip-path'];
      return clipPath !== undefined && isCollapsedClipPath(clipPath) ? `style clip-path:${clipPath}` : null;
    },
  ],
  [
    'zero-size',
    (_element, style) => {
      const overflow = style.overflow?.split(/\s+/).find((token) => token === 'hidden' || token === 'clip');
      if (overflow === undefined) return null;
      const property = SIZE_PROPERTIES.find((size) => atMost(style[size], 1, 0));
      return property === undefined ? null : `style ${property}:${style[property]};overflow:${overflow}`;
    },
  ],
  [
    'same-color',
    (_element, style, backdrop) => {
      const color = parseColor(style.color);
      if (!color) return null;
      // Gradient headlines are `color:transparent` over the element's own gradient, clipped to the glyphs.
      if (color.a === 0) return hasPaintedBackground(style) ? null : `style color:${style.color}`;
      if (!backdrop) return null;
      return contrastRatio(blend(color, backdrop.color), backdrop.color) < MIN_CONTRAST
        ? `style color:${style.color} on ${backdrop.label}`
        : null;
    },
  ],
  [
    'utility-class',
    (element) => {
      const tokens = (element.attribs.class ?? '').split(/\s+/);
      if (tokens.some((token) => RESPONSIVE_DISPLAY_CLASSES.some((pattern) => pattern.test(token)))) return null;
      const utility = tokens.find((token) => UTILITY_CLASSES.has(token));
      return utility === undefined ? null : `class ${utility}`;
    },
  ],
  [
    'aria-hidden',
    (element) => (element.attribs['aria-hidden']?.trim().toLowerCase() === 'true' ? 'attribute aria-hidden' : null),
  ],
];

/** Nearest self-or-ancestor background that is not fully transparent, composited over what lies behind it. */
function backdropOf(style: DeclaredStyle, inherited: Backdrop | null): Backdrop | null {
  const declared = style['background-color'];
  if (declared === undefined || KEEPS_BACKDROP.has(declared)) return inherited;
  const color = parseColor(declared);
  if (!color) return null;
  if (color.a === 0) return inherited;
  if (color.a === 1) return { color, label: declared };
  return inherited ? { color: blend(color, inherited.color), label: declared } : null;
}

/** Elements whose text is never emitted, so annotating them would only add noise. */
function isSkipped(element: Element, parent: ParentNode): boolean {
  if (element.name === 'script' || element.name === 'style') return true;
  if (element.name === 'input' && element.attribs.type?.trim().toLowerCase() === 'hidden') return true;
  return isTag(parent) && parent.name === 'head' && element.name !== 'title';
}

interface Frame {
  parent: ParentNode;
  inherited: readonly Hiding[];
  backdrop: Backdrop | null;
}

/**
 * Lists, for every element a person cannot see, the techniques that hide it (its own and those of its ancestors).
 * `aria-hidden` is recorded as advisory only: callers decide that it does not hide text from sighted readers.
 */
export function annotateVisibility(doc: ParsedDocument, styles: StyleResolution['styles']): VisibilityMap {
  const visibility: VisibilityMap = new Map();
  // An explicit stack: markup nested deeper than the call stack allows must not crash a scan.
  const pending: Frame[] = [{ parent: doc.root, inherited: [], backdrop: { color: WHITE, label: 'white' } }];

  for (let frame = pending.pop(); frame !== undefined; frame = pending.pop()) {
    const { parent, inherited, backdrop } = frame;
    for (const child of parent.children) {
      if (!isTag(child)) {
        // Template contents hang off the template element as a nested document fragment.
        if (hasChildren(child)) pending.push({ parent: child, inherited, backdrop });
        continue;
      }
      if (isSkipped(child, parent)) continue;

      const style = styles.get(child) ?? {};
      const ownBackdrop = backdropOf(style, backdrop);
      const hidings = inherited.filter(
        (hiding) =>
          !(hiding.technique === 'visibility-hidden' && style.visibility === 'visible') &&
          !(hiding.technique === 'font-size-zero' && declaresLegibleFontSize(style)),
      );
      for (const [technique, check] of CHECKS) {
        if (hidings.some((hiding) => hiding.technique === technique)) continue;
        const detail = check(child, style, ownBackdrop);
        if (detail !== null) hidings.push({ technique, detail });
      }
      if (hidings.length > 0) visibility.set(child, hidings);
      pending.push({ parent: child, inherited: hidings, backdrop: ownBackdrop });
    }
  }
  return visibility;
}
