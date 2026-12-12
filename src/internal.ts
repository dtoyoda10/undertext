/** Contracts between internal modules. Not part of the published API (these reference bundled dependencies). */
import type { Document, Element } from 'domhandler';
import type { Fetcher, Hiding, InputFormat, Severity } from './types.js';

/** parse5 output through the htmlparser2 tree adapter, with `sourceCodeLocation` on nodes when available. */
export interface ParsedDocument {
  format: InputFormat;
  root: Document;
  /** False for Markdown and plain text, whose DOM is synthesised and has no usable source positions. */
  hasLocations: boolean;
}

export type TrackedProperty =
  | 'display'
  | 'visibility'
  | 'opacity'
  | 'font-size'
  | 'position'
  | 'left'
  | 'top'
  | 'text-indent'
  | 'clip'
  | 'clip-path'
  | 'width'
  | 'height'
  | 'max-width'
  | 'max-height'
  | 'overflow'
  | 'color'
  | 'background-color';

/** Winning declared value per property (lower-cased, trimmed, `!important` removed). No inheritance applied. */
export type DeclaredStyle = Partial<Record<TrackedProperty, string>>;

export interface StyleResolution {
  styles: Map<Element, DeclaredStyle>;
  notes: string[];
}

export interface StyleOptions {
  baseUrl?: string;
  fetcher?: Fetcher;
}

/** Hidings per element, own and inherited, de-duplicated by technique. Elements absent from the map are visible. */
export type VisibilityMap = Map<Element, Hiding[]>;

export type UnicodeKind = 'unicode-tag' | 'unicode-zero-width' | 'unicode-bidi' | 'unicode-variation-selector';

export interface UnicodeHit {
  kind: UnicodeKind;
  /** UTF-16 offset of the first character of the run. */
  index: number;
  /** Number of code points in the run. */
  count: number;
  /** Recovered text for `unicode-tag` and for `unicode-variation-selector` runs that decode to printable ASCII. */
  decoded: string | null;
}

export interface ScoreResult {
  score: number;
  severity: Severity;
  signals: string[];
}
