import type { UnicodeHit, UnicodeKind } from '../internal.js';

const ZERO_WIDTH = new Set([0x200b, 0x200c, 0x200d, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0xfeff, 0x180e, 0x00ad]);
const BLACK_FLAG = 0x1f3f4;
const CANCEL_TAG = 0xe007f;
const MIN_SELECTOR_RUN = 4;
const LETTER = /^\p{L}$/u;
const PRINTABLE = /^[\x20-\x7e\n\t]*$/;

interface Scan {
  codePoints: number[];
  /** UTF-16 offset of each code point. */
  offsets: number[];
  /** Kind under which each code point is reported, or null when it is kept. */
  reported: (UnicodeKind | null)[];
}

function classOf(codePoint: number): UnicodeKind | null {
  if (codePoint >= 0xe0000 && codePoint <= 0xe007f) return 'unicode-tag';
  if (ZERO_WIDTH.has(codePoint)) return 'unicode-zero-width';
  if ((codePoint >= 0x202a && codePoint <= 0x202e) || (codePoint >= 0x2066 && codePoint <= 0x2069)) return 'unicode-bidi';
  if ((codePoint >= 0xfe00 && codePoint <= 0xfe0f) || (codePoint >= 0xe0100 && codePoint <= 0xe01ef)) {
    return 'unicode-variation-selector';
  }
  return null;
}

function isTagLetterOrDigit(codePoint: number): boolean {
  return (codePoint >= 0xe0030 && codePoint <= 0xe0039) || (codePoint >= 0xe0061 && codePoint <= 0xe007a);
}

/** An emoji subdivision flag is U+1F3F4, a 3 to 7 character region code in tag letters and digits, then CANCEL TAG. */
function isSubdivisionFlag(codePoints: readonly number[], start: number, end: number): boolean {
  const length = end - start;
  if (codePoints[start - 1] !== BLACK_FLAG || length < 4 || length > 8 || codePoints[end - 1] !== CANCEL_TAG) return false;
  for (let i = start; i < end - 1; i += 1) {
    if (!isTagLetterOrDigit(codePoints[i] ?? 0)) return false;
  }
  return true;
}

function isLetter(codePoint: number | undefined): boolean {
  return codePoint !== undefined && LETTER.test(String.fromCodePoint(codePoint));
}

/**
 * Every exclusion looks only at characters that are never removed (or at the run itself), so removing the
 * reported characters cannot turn a kept character into a reported one: stripping is a fixed point in one pass.
 */
function scan(text: string): Scan {
  const codePoints: number[] = [];
  const offsets: number[] = [];
  let offset = 0;
  for (const char of text) {
    codePoints.push(char.codePointAt(0) ?? 0);
    offsets.push(offset);
    offset += char.length;
  }
  const classes = codePoints.map(classOf);
  const reported: (UnicodeKind | null)[] = new Array<UnicodeKind | null>(codePoints.length).fill(null);

  // A joiner is benign only between two visible non-ASCII characters; emoji presentation selectors may sit between.
  const joinsVisibleText = (index: number, step: 1 | -1): boolean => {
    let i = index + step;
    while (classes[i] === 'unicode-variation-selector') i += step;
    const neighbour = codePoints[i];
    return neighbour !== undefined && neighbour > 0x7f && classes[i] === null;
  };

  let i = 0;
  while (i < codePoints.length) {
    if (classes[i] === null) {
      i += 1;
      continue;
    }
    // A cluster is a maximal stretch of candidate characters of any kind.
    let end = i;
    let selectors = 0;
    while (end < codePoints.length && classes[end] !== null) {
      if (classes[end] === 'unicode-variation-selector') selectors += 1;
      end += 1;
    }
    for (let j = i; j < end; j += 1) {
      const codePoint = codePoints[j] ?? 0;
      const kind = classes[j] ?? null;
      if (kind === 'unicode-bidi') {
        reported[j] = kind;
      } else if (kind === 'unicode-variation-selector') {
        // Counted across the cluster so that selectors split up by other invisible characters are still a run.
        if (selectors >= MIN_SELECTOR_RUN) reported[j] = kind;
      } else if (kind === 'unicode-zero-width') {
        const benign =
          codePoint === 0xfeff
            ? j === 0
            : codePoint === 0x200c || codePoint === 0x200d
              ? joinsVisibleText(j, -1) && joinsVisibleText(j, 1)
              : codePoint === 0x00ad && isLetter(codePoints[j - 1]) && isLetter(codePoints[j + 1]);
        if (!benign) reported[j] = kind;
      } else if (kind === 'unicode-tag') {
        let tagEnd = j;
        while (tagEnd < end && classes[tagEnd] === 'unicode-tag') tagEnd += 1;
        if (!isSubdivisionFlag(codePoints, j, tagEnd)) reported.fill(kind, j, tagEnd);
        j = tagEnd - 1;
      }
    }
    i = end;
  }
  return { codePoints, offsets, reported };
}

function decodeTags(codePoints: readonly number[]): string {
  let decoded = '';
  for (const codePoint of codePoints) {
    if (codePoint >= 0xe0020 && codePoint <= 0xe007e) decoded += String.fromCodePoint(codePoint - 0xe0000);
  }
  return decoded;
}

function decodeSelectors(codePoints: readonly number[]): string | null {
  const bytes = Uint8Array.from(codePoints, (codePoint) => (codePoint >= 0xe0100 ? codePoint - 0xe0100 + 16 : codePoint - 0xfe00));
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return PRINTABLE.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/** Runs of invisible or smuggling characters, in order of appearance. */
export function findInvisible(text: string): UnicodeHit[] {
  const { codePoints, offsets, reported } = scan(text);
  const hits: UnicodeHit[] = [];
  let i = 0;
  while (i < reported.length) {
    const kind = reported[i] ?? null;
    if (kind === null) {
      i += 1;
      continue;
    }
    let end = i + 1;
    while (reported[end] === kind) end += 1;
    const run = codePoints.slice(i, end);
    const decoded =
      kind === 'unicode-tag' ? decodeTags(run) : kind === 'unicode-variation-selector' ? decodeSelectors(run) : null;
    hits.push({ kind, index: offsets[i] ?? 0, count: end - i, decoded });
    i = end;
  }
  return hits;
}

/** `text` with every character that findInvisible reports removed. */
export function stripInvisible(text: string): string {
  const { codePoints, reported } = scan(text);
  if (!reported.some((kind) => kind !== null)) return text;
  let kept = '';
  for (let i = 0; i < codePoints.length; i += 1) {
    if (reported[i] === null) kept += String.fromCodePoint(codePoints[i] ?? 0);
  }
  return kept;
}
