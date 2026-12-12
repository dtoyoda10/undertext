import { resolveStyles } from './css/index.js';
import { BudgetExceeded, runWithin } from './input/budget.js';
import { detectFormat } from './input/detect.js';
import { parseDocument } from './parse/index.js';
import { scoreText } from './score/index.js';
import type { CleanOptions, Fetcher, Finding, Hiding, ScanOptions, ScanResult, Segment, SourceLocation } from './types.js';
import { DEFAULT_SCAN_TIMEOUT_MS, PrivateNetworkError, SEVERITY_ORDER, UndertextError } from './types.js';
import { findInvisible, stripInvisible } from './unicode/index.js';
import { VERSION } from './version.js';
import { buildSegments, countWords, placementOf, renderText } from './views/index.js';
import { annotateVisibility } from './visibility/index.js';

/** C0 except tab and newline, DEL and C1: a browser renders none of them, and a terminal obeys some (ESC, BEL, CR). */
const CONTROL_CHARACTERS = /[^\P{Cc}\n\t]/gu;
/** Bytes that did not decode as UTF-8, and control characters no text format uses. */
const BINARY_CHARACTERS = /\uFFFD|[^\P{Cc}\s]/gu;
const BINARY_SHARE = 0.1;
const EMPTY_HINT = 'an empty input usually means the download or command that produced it failed';
const EVERY_PROFILE: Segment['profiles'] = ['raw', 'text', 'markdown'];

interface Analysis {
  result: Omit<ScanResult, 'findings' | 'summary'>;
  /** False when the structural scan ran out of time and the segments are the raw lines of the input. */
  structural: boolean;
}

/** Notes about the input itself, so an all-clear over something that is not a page is never unqualified. */
function inputNotes(content: string): string[] {
  const suspect = content.match(BINARY_CHARACTERS)?.length ?? 0;
  return suspect > content.length * BINARY_SHARE
    ? [`input does not look like text (${suspect.toLocaleString('en-US')} undecodable or control characters): the result is not meaningful`]
    : [];
}

/** Stylesheets a fetcher refused as private-network are counted, not failed: the page did not earn an error per link. */
function countingRefusals(fetcher: Fetcher | undefined, refused: PrivateNetworkError[]): Fetcher | undefined {
  if (fetcher === undefined) return undefined;
  return async (url, limits, kind) => {
    try {
      return await fetcher(url, limits, kind);
    } catch (error) {
      if (!(error instanceof PrivateNetworkError)) throw error;
      refused.push(error);
      return { url, status: 0, contentType: null, body: '' };
    }
  };
}

function refusalNotes(refused: readonly PrivateNetworkError[]): string[] {
  const [first] = refused;
  if (first === undefined) return [];
  const hint = first.hint === null ? '' : ` (${first.hint})`;
  return [
    `skipped ${refused.length} linked stylesheet${refused.length === 1 ? '' : 's'} on loopback or private-network addresses: ` +
      `text hidden only by those is counted as visible${hint}`,
  ];
}

/** Below this many visible words a page with large inline scripts is taken to be drawn by them. */
const SPARSE_PAGE_WORDS = 200;
const SCRIPT_PAYLOAD_CHARS = 10_000;

/** Characters inside `<script>` elements. A linear scan: the input may be 20 MB of anything. */
function scriptChars(content: string): number {
  const lower = content.toLowerCase();
  let total = 0;
  for (let position = 0; ; ) {
    const open = lower.indexOf('<script', position);
    if (open === -1) break;
    const start = lower.indexOf('>', open);
    if (start === -1) break;
    const close = lower.indexOf('</script', start);
    if (close === -1) break;
    total += close - start - 1;
    position = close + '</script'.length;
  }
  return total;
}

/** A page that ships little text and a lot of script is usually drawn in the browser: say that the drawn page was not seen. */
function scriptRenderedNotes(content: string, humanWords: number): string[] {
  if (humanWords >= SPARSE_PAGE_WORDS) return [];
  const payload = scriptChars(content);
  if (payload < SCRIPT_PAYLOAD_CHARS) return [];
  return [
    `this page appears to be rendered by JavaScript (${humanWords.toLocaleString('en-US')} visible ${humanWords === 1 ? 'word' : 'words'}, ` +
      `${payload.toLocaleString('en-US')} characters of script): undertext sees only the server HTML, not what the scripts draw`,
  ];
}

/** The raw input, one visible segment per non-blank line: all that is known when the structure could not be analysed. */
function plainTextSegments(content: string): Segment[] {
  const segments: Segment[] = [];
  let offset = 0;
  content.split('\n').forEach((line, index) => {
    if (line.trim() !== '') {
      segments.push({
        text: line,
        channel: 'text',
        hidden: false,
        techniques: [],
        profiles: EVERY_PROFILE,
        location: { line: index + 1, column: 1, startOffset: offset, endOffset: offset + line.length },
        blockStart: true,
      });
    }
    offset += line.length + 1;
  });
  return segments;
}

async function analyse(content: string, options: ScanOptions): Promise<Analysis> {
  const source = options.source ?? '<string>';
  if (content.trim() === '') throw new UndertextError('input', `${source} is empty`, EMPTY_HINT);
  const timeoutMs = options.timeoutMs ?? DEFAULT_SCAN_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new UndertextError('usage', 'timeoutMs must be a positive number of milliseconds');
  const format = options.format ?? detectFormat({ content });
  // An agent given a Markdown or plain-text file reads the file itself, comments included; a web page is usually converted first.
  const profile = options.profile ?? (format === 'html' ? 'text' : 'raw');
  const deadline = Date.now() + timeoutMs;
  const refused: PrivateNetworkError[] = [];
  let segments: Segment[];
  let notes: string[];
  let structural = true;
  try {
    const doc = runWithin(deadline, () => parseDocument(content, format));
    const resolution = await resolveStyles(doc, { baseUrl: options.baseUrl, fetcher: countingRefusals(options.fetcher, refused) });
    segments = runWithin(deadline, () => buildSegments(doc, annotateVisibility(doc, resolution.styles)));
    notes = [...resolution.notes, ...refusalNotes(refused)];
  } catch (error) {
    if (!(error instanceof BudgetExceeded)) throw error;
    structural = false;
    segments = plainTextSegments(content);
    notes = [
      `structural scan timed out after ${timeoutMs / 1000} s: scanned as plain text instead (invisible Unicode and instruction ` +
        'wording in the raw input); text hidden by markup or CSS was not identified',
    ];
  }
  const humanWords = countWords(segments, (segment) => !segment.hidden);
  const rendered = structural && format === 'html' ? scriptRenderedNotes(content, humanWords) : [];
  return {
    structural,
    result: {
      version: VERSION,
      source,
      format,
      profile,
      humanWords,
      agentWords: countWords(segments, (segment) => segment.profiles.includes(profile)),
      segments,
      // The same stylesheet linked twice fails twice: one note says it.
      notes: [...new Set([...(options.notes ?? []), ...inputNotes(content), ...rendered, ...notes])],
    },
  };
}

/**
 * The units a finding is reported for. A run of hidden body text is one unit however much markup cuts it up,
 * so an instruction split by `<b>`, `<br>` or `<li>` is scored as the sentence an agent reads. Visible text ends
 * a run, and so does a new block hidden by a different element; a hidden attribute or comment in the middle is
 * its own unit and leaves the run open.
 */
function findingUnits(segments: readonly Segment[]): number[][] {
  const units: number[][] = [];
  let run: number[] | null = null;
  segments.forEach((segment, index) => {
    if (segment.hidden && segment.channel === 'text') {
      // A new block under a different hiding element is another text: two closed tab panels are not one sentence.
      const first = run === null ? undefined : segments[run[0] ?? index];
      const sameText = first !== undefined && (!segment.blockStart || placementOf(first).hiddenRoot === placementOf(segment).hiddenRoot);
      if (run === null || !sameText) {
        run = [index];
        units.push(run);
      } else {
        run.push(index);
      }
      return;
    }
    if (!segment.hidden) run = null;
    units.push([index]);
  });
  return units;
}

function spanOf(parts: readonly Segment[]): SourceLocation | null {
  const first = parts[0]?.location ?? null;
  if (first === null) return null;
  const endOffset = Math.max(...parts.map((part) => part.location?.endOffset ?? first.endOffset));
  return { ...first, endOffset };
}

/**
 * `visibilityKnown` is false in the plain-text fallback: nothing says which lines a person sees, so every line
 * is scored and the ones that read like an instruction are reported with no hiding technique.
 */
function findingFor(
  parts: readonly Segment[],
  segmentIndex: number,
  visibilityKnown: boolean,
  visibleText: () => string,
): Omit<Finding, 'id'> | null {
  const [first] = parts;
  if (first === undefined) return null;
  const raw = parts.map((part) => part.text).join(' ');
  const hits = findInvisible(raw);
  if (visibilityKnown && !first.hidden && hits.length === 0) return null;
  const techniques: Hiding[] = [];
  for (const hiding of parts.flatMap((part) => part.techniques)) {
    if (!techniques.some((known) => known.technique === hiding.technique)) techniques.push(hiding);
  }
  for (const hit of hits) {
    if (!techniques.some((hiding) => hiding.technique === hit.kind)) {
      techniques.push({ technique: hit.kind, detail: `${hit.count} invisible character${hit.count === 1 ? '' : 's'}` });
    }
  }
  const decoded = hits.flatMap((hit) => (hit.decoded === null ? [] : [hit.decoded])).join(' ') || null;
  const text = stripInvisible(raw).replace(/\s+/g, ' ').trim();
  if (text === '' && decoded === null) return null;
  // Visible text is the page's own content: only what was smuggled inside it is scored.
  const scoredText = [first.hidden || !visibilityKnown ? text : '', decoded ?? ''].join(' ').trim();
  const collapsed = parts.every((part) => placementOf(part).collapsed);
  let scored = scoreText(scoredText, techniques.map((hiding) => hiding.technique), { collapsed });
  // Words a person can read elsewhere on the page are not hidden from them: a copy-button attribute repeating a code block is not a lead.
  if (scored.severity !== 'info' && decoded === null && first.hidden && visibleText().includes(comparable(text))) {
    scored = { score: scored.score, severity: 'info', signals: [...scored.signals, VISIBLE_DUPLICATE_SIGNAL] };
  }
  if (!visibilityKnown && hits.length === 0 && scored.severity === 'info') return null;
  return {
    severity: scored.severity,
    score: scored.score,
    signals: scored.signals,
    text,
    decoded,
    techniques,
    channel: first.channel,
    profiles: first.profiles,
    location: spanOf(parts),
    segmentIndex,
  };
}

const VISIBLE_DUPLICATE_SIGNAL = 'duplicates-visible';
const ADDRESS_SIGNAL = 'addresses-ai';

function comparable(text: string): string {
  return stripInvisible(text).replace(/\s+/g, ' ').trim().toLowerCase();
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => word !== '').length;
}

/**
 * Computes the human view and the agent view of `content` and lists the text only the agent gets.
 * Performs no network access unless `options.fetcher` is given. Rejects with UndertextError code `input`
 * when the content is empty; content that does not look like text is scanned and flagged in `notes`.
 */
export async function scan(content: string, options: ScanOptions = {}): Promise<ScanResult> {
  const { result, structural } = await analyse(content, options);
  let visible: string | null = null;
  const visibleText = (): string => {
    visible ??= comparable(result.segments.filter((segment) => !segment.hidden && segment.channel === 'text').map((segment) => segment.text).join(' '));
    return visible;
  };
  const findings = findingUnits(result.segments)
    .map((unit) =>
      findingFor(unit.map((index) => result.segments[index]).filter((segment) => segment !== undefined), unit[0] ?? 0, structural, visibleText),
    )
    .filter((finding) => finding !== null)
    .map((finding, index) => ({ id: `F${index + 1}`, ...finding }))
    .sort((a, b) => SEVERITY_ORDER.indexOf(b.severity) - SEVERITY_ORDER.indexOf(a.severity) || a.segmentIndex - b.segmentIndex);
  const inProfile = findings.filter((finding) => finding.profiles.includes(result.profile));
  const count = (severity: Finding['severity']) => inProfile.filter((finding) => finding.severity === severity).length;
  // Text smuggled in invisible characters is in no segment, yet the agent reads it once decoded.
  const smuggledWords = inProfile.reduce((total, finding) => total + wordCount(finding.decoded ?? ''), 0);
  return {
    ...result,
    agentWords: result.agentWords + smuggledWords,
    findings,
    summary: {
      high: count('high'),
      warn: count('warn'),
      info: count('info'),
      addressesAi: inProfile.filter((finding) => finding.severity === 'info' && finding.signals.includes(ADDRESS_SIGNAL)).length,
    },
  };
}

/** `clean`, plus the notes the pipeline recorded (skipped stylesheets and the like) for the CLI to print on stderr. */
export async function cleanWithNotes(content: string, options: CleanOptions = {}): Promise<{ text: string; notes: string[] }> {
  const { result } = await analyse(content, options);
  const text = stripInvisible(renderText(result.segments, null));
  const removed = text.match(CONTROL_CHARACTERS)?.length ?? 0;
  const notes = removed > 0 ? [...result.notes, `removed ${removed} control ${removed === 1 ? 'character' : 'characters'}`] : result.notes;
  return { text: text.replace(CONTROL_CHARACTERS, ''), notes };
}

/**
 * The text a person sees, with invisible Unicode and control characters removed. Performs no network access
 * unless given a fetcher. Rejects with UndertextError code `input` when the content is empty.
 */
export async function clean(content: string, options: CleanOptions = {}): Promise<string> {
  return (await cleanWithNotes(content, options)).text;
}
