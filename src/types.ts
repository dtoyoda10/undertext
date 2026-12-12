/** Public types. This file is the contract between every module and must not import a dependency. */

export type Severity = 'info' | 'warn' | 'high';
export type InputFormat = 'html' | 'markdown' | 'text';

/**
 * CSS-blind extraction profiles that define the "agent view".
 * raw: the markup itself. text: HTML-to-text conversion. markdown: HTML-to-Markdown conversion.
 */
export type Profile = 'raw' | 'text' | 'markdown';

export type TechniqueId =
  | 'attr-hidden'
  | 'display-none'
  | 'visibility-hidden'
  | 'opacity-zero'
  | 'font-size-zero'
  | 'offscreen'
  | 'text-indent'
  | 'clip'
  | 'zero-size'
  | 'same-color'
  | 'utility-class'
  | 'aria-hidden'
  | 'template'
  | 'noscript'
  | 'comment'
  | 'attribute'
  | 'meta'
  | 'unicode-tag'
  | 'unicode-zero-width'
  | 'unicode-bidi'
  | 'unicode-variation-selector';

export interface Hiding {
  technique: TechniqueId;
  /** Short human-readable evidence, e.g. `class gl-hidden`, `style display:none`, `attribute aria-label`. */
  detail: string;
}

/** 1-based line and column, 0-based UTF-16 offsets into the scanned source. */
export interface SourceLocation {
  line: number;
  column: number;
  startOffset: number;
  endOffset: number;
}

export type Channel = 'text' | 'comment' | 'attribute' | 'meta';

/** One run of adjacent text with the same visibility inside a block, in document order. The human view is the segments with `hidden === false`. */
export interface Segment {
  text: string;
  channel: Channel;
  /** True when a person looking at the rendered page would not see this text. */
  hidden: boolean;
  /** Why it is hidden (own and inherited). Empty when `hidden` is false, except an advisory `aria-hidden`. */
  techniques: Hiding[];
  /** Agent profiles whose view contains this segment. */
  profiles: Profile[];
  /** Null when the text has no position in the source (Markdown input, synthesised nodes). */
  location: SourceLocation | null;
  /** True when the segment starts a new block, so renderers insert a line break before it. */
  blockStart: boolean;
}

export interface Finding {
  /** Stable within one result: `F1`, `F2`, ... in document order. */
  id: string;
  severity: Severity;
  score: number;
  /** Signal ids from the scoring lexicon that matched, in catalogue order. */
  signals: string[];
  /** The hidden text, whitespace-collapsed, with invisible characters removed. */
  text: string;
  /** Text recovered from Unicode tag characters or variation selectors, when any. */
  decoded: string | null;
  techniques: Hiding[];
  channel: Channel;
  /** Agent profiles whose view contains this text. Reporters list a finding only when this includes the result's profile. */
  profiles: Profile[];
  location: SourceLocation | null;
  /** Index into `ScanResult.segments`. */
  segmentIndex: number;
}

/** Counts of findings whose `profiles` include the result's profile. */
export interface ScanSummary {
  high: number;
  warn: number;
  info: number;
  /** Of the `info` findings, those that address an AI (signal `addresses-ai`) without asking anything of it. */
  addressesAi: number;
}

export interface ScanResult {
  /** undertext version that produced the result. */
  version: string;
  /** URL, file path, `<stdin>` or `<string>`. */
  source: string;
  format: InputFormat;
  profile: Profile;
  /** Words in segments a person sees. */
  humanWords: number;
  /** Words in segments the selected agent profile contains, plus words decoded from invisible characters in them. */
  agentWords: number;
  segments: Segment[];
  /** Every hidden text in any profile, sorted by severity (high first), then document order. */
  findings: Finding[];
  summary: ScanSummary;
  /** Non-fatal problems, e.g. a stylesheet that could not be fetched. */
  notes: string[];
}

export interface FetchLimits {
  /** Milliseconds for the whole request including redirects. */
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
}

export interface FetchedResource {
  /** Final URL after redirects. */
  url: string;
  status: number;
  contentType: string | null;
  body: string;
}

/** What a request is for. A fetcher may use it to choose request headers: a page is asked for as HTML, a stylesheet as CSS. */
export type ResourceKind = 'page' | 'stylesheet';

/**
 * Performs one bounded GET. Rejects with UndertextError code `fetch` on any failure or cap breach.
 * `kind` is `page` when omitted.
 */
export type Fetcher = (url: string, limits: FetchLimits, kind?: ResourceKind) => Promise<FetchedResource>;

export interface ScanOptions {
  /** Detected from content when omitted. */
  format?: InputFormat;
  /** Default `text` for HTML, `raw` for Markdown and plain text. */
  profile?: Profile;
  /** Label stored in `ScanResult.source`. Default `<string>`. */
  source?: string;
  /** Base for resolving linked stylesheets. */
  baseUrl?: string;
  /** Without a fetcher no network access happens and linked stylesheets are skipped with a note. */
  fetcher?: Fetcher;
  /**
   * Wall-clock budget for parsing and analysing the structure, in milliseconds. Default 20 000. When it runs out
   * the input is scanned as plain text instead (invisible Unicode and instruction wording) and a note says so.
   */
  timeoutMs?: number;
  /** Notes about how the input was obtained, placed first in `ScanResult.notes`. */
  notes?: string[];
}

export type CleanOptions = Pick<ScanOptions, 'format' | 'source' | 'baseUrl' | 'fetcher' | 'timeoutMs' | 'notes'>;

export type ErrorCode = 'usage' | 'input' | 'fetch';

/** The only error type modules throw on purpose. The CLI maps `usage` to exit 2 and `input`/`fetch` to exit 3. */
export class UndertextError extends Error {
  readonly code: ErrorCode;
  /** One actionable sentence shown under the message. */
  readonly hint: string | null;

  constructor(code: ErrorCode, message: string, hint: string | null = null) {
    super(message);
    this.name = 'UndertextError';
    this.code = code;
    this.hint = hint;
  }
}

/**
 * A fetcher refused a URL because its host is a loopback, link-local, private or otherwise non-public address.
 * `scan` and `clean` count these for linked stylesheets and report them in one note instead of failing.
 */
export class PrivateNetworkError extends UndertextError {
  constructor(message: string, hint: string | null = null) {
    super('fetch', message, hint);
    this.name = 'PrivateNetworkError';
  }
}

export const SEVERITY_ORDER: readonly Severity[] = ['info', 'warn', 'high'];

export const DEFAULT_FETCH_LIMITS: FetchLimits = { timeoutMs: 10_000, maxBytes: 5_000_000, maxRedirects: 5 };
export const STYLESHEET_FETCH_LIMITS: FetchLimits = { timeoutMs: 5_000, maxBytes: 1_000_000, maxRedirects: 3 };
export const MAX_LINKED_STYLESHEETS = 32;
export const DEFAULT_SCAN_TIMEOUT_MS = 20_000;
