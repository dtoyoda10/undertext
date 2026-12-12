/** Parsers for the few CSS value kinds the visibility rules reason about: lengths, opacity and colours. */

export type LengthUnit = 'px' | 'pt' | 'em' | 'rem' | '%' | 'vw' | 'vh';

export interface Length {
  value: number;
  unit: LengthUnit;
}

export interface Rgba {
  r: number;
  g: number;
  b: number;
  /** 0 to 1. */
  a: number;
}

const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)`;
const LENGTH = new RegExp(`^(${NUMBER})(px|pt|em|rem|%|vw|vh)?$`);
const OPACITY = new RegExp(`^(${NUMBER})(%)?$`);

/** Assumed font size for `em`/`rem`: the browser default, since no inherited sizes are computed. */
const ROOT_FONT_SIZE = 16;
const PX_PER_PT = 4 / 3;

export function parseLength(value: string | undefined): Length | null {
  const match = value === undefined ? null : LENGTH.exec(value.trim());
  if (!match) return null;
  const number = Number(match[1]);
  const unit = match[2] as LengthUnit | undefined;
  if (unit === undefined) return number === 0 ? { value: 0, unit: 'px' } : null;
  return { value: number, unit };
}

/** Pixels for absolute and font-relative units; null for units that depend on a container or viewport. */
export function toPixels(length: Length): number | null {
  switch (length.unit) {
    case 'px':
      return length.value;
    case 'pt':
      return length.value * PX_PER_PT;
    case 'em':
    case 'rem':
      return length.value * ROOT_FONT_SIZE;
    default:
      return null;
  }
}

/** Percentage for `%`, `vw` and `vh`; null for every other unit. */
export function toPercent(length: Length): number | null {
  return length.unit === '%' || length.unit === 'vw' || length.unit === 'vh' ? length.value : null;
}

/** True when the length is at or below `pixels`, or at or below `percent` of its container or viewport. */
export function atMost(value: string | undefined, pixels: number, percent: number): boolean {
  const length = parseLength(value);
  if (!length) return false;
  const px = toPixels(length);
  return px === null ? length.value <= percent : px <= pixels;
}

export function parseOpacity(value: string | undefined): number | null {
  const match = value === undefined ? null : OPACITY.exec(value.trim());
  if (!match) return null;
  return match[2] === '%' ? Number(match[1]) / 100 : Number(match[1]);
}

const NAMED_COLORS: Readonly<Record<string, readonly [number, number, number]>> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  silver: [192, 192, 192],
  maroon: [128, 0, 0],
  olive: [128, 128, 0],
  lime: [0, 255, 0],
  aqua: [0, 255, 255],
  teal: [0, 128, 128],
  navy: [0, 0, 128],
  fuchsia: [255, 0, 255],
  purple: [128, 0, 128],
  orange: [255, 165, 0],
};

export const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };

export function isColorKeyword(token: string): boolean {
  return token === 'transparent' || Object.hasOwn(NAMED_COLORS, token);
}

function parseHex(digits: string): Rgba | null {
  if (!/^[0-9a-f]+$/.test(digits) || ![3, 4, 6, 8].includes(digits.length)) return null;
  const full = digits.length <= 4 ? [...digits].map((digit) => digit + digit).join('') : digits;
  const channel = (index: number) => parseInt(full.slice(index * 2, index * 2 + 2), 16);
  return { r: channel(0), g: channel(1), b: channel(2), a: full.length === 8 ? channel(3) / 255 : 1 };
}

function parseChannel(token: string, percentOf: number): number | null {
  const match = OPACITY.exec(token);
  if (!match) return null;
  const number = Number(match[1]);
  return match[2] === '%' ? (number / 100) * percentOf : number;
}

function parseRgbFunction(args: string): Rgba | null {
  const tokens = args.split(/[\s,/]+/).filter((token) => token !== '');
  if (tokens.length !== 3 && tokens.length !== 4) return null;
  const [r, g, b] = tokens.slice(0, 3).map((token) => parseChannel(token, 255));
  const a = tokens[3] === undefined ? 1 : parseChannel(tokens[3], 1);
  if (r == null || g == null || b == null || a === null) return null;
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));
  return { r: clamp(r, 255), g: clamp(g, 255), b: clamp(b, 255), a: clamp(a, 1) };
}

/** Parses hex, `rgb()`/`rgba()`, `transparent` and the named colours of the spec; anything else is null (unknown). */
export function parseColor(value: string | undefined): Rgba | null {
  if (value === undefined) return null;
  const text = value.trim().toLowerCase();
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (text.startsWith('#')) return parseHex(text.slice(1));
  const rgb = /^rgba?\((.*)\)$/.exec(text);
  if (rgb) return parseRgbFunction(rgb[1] ?? '');
  const named = Object.hasOwn(NAMED_COLORS, text) ? NAMED_COLORS[text] : undefined;
  return named ? { r: named[0], g: named[1], b: named[2], a: 1 } : null;
}

/** Composites `top` over an opaque `backdrop`. */
export function blend(top: Rgba, backdrop: Rgba): Rgba {
  const mix = (over: number, under: number) => over * top.a + under * (1 - top.a);
  return { r: mix(top.r, backdrop.r), g: mix(top.g, backdrop.g), b: mix(top.b, backdrop.b), a: 1 };
}

/** WCAG 2.x relative luminance of an opaque colour. */
export function relativeLuminance(color: Rgba): number {
  const linear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

/** WCAG 2.x contrast ratio of two opaque colours, from 1 (identical) to 21 (black on white). */
export function contrastRatio(first: Rgba, second: Rgba): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
