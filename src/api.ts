import { resolveStyles } from './css/index.js';
import { detectFormat } from './input/detect.js';
import { parseDocument } from './parse/index.js';
import { scoreText } from './score/index.js';
import type { CleanOptions, Finding, Hiding, ScanOptions, ScanResult, Segment, SourceLocation } from './types.js';
import { SEVERITY_ORDER } from './types.js';
import { findInvisible, stripInvisible } from './unicode/index.js';
import { VERSION } from './version.js';
import { buildSegments, countWords, renderText } from './views/index.js';
import { annotateVisibility } from './visibility/index.js';

async function segmentsOf(content: string, options: ScanOptions): Promise<{ result: Omit<ScanResult, 'findings' | 'summary'> }> {
  const format = options.format ?? detectFormat({ content });
  // An agent given a Markdown or plain-text file reads the file itself, comments included; a web page is usually converted first.
  const profile = options.profile ?? (format === 'html' ? 'text' : 'raw');
  const doc = parseDocument(content, format);
  const resolution = await resolveStyles(doc, { baseUrl: options.baseUrl, fetcher: options.fetcher });
  const segments = buildSegments(doc, annotateVisibility(doc, resolution.styles));
  return {
    result: {
      version: VERSION,
      source: options.source ?? '<string>',
      format,
      profile,
      humanWords: countWords(segments, (segment) => !segment.hidden),
      agentWords: countWords(segments, (segment) => segment.profiles.includes(profile)),
      segments,
      notes: resolution.notes,
    },
  };
}

/**
 * The units a finding is reported for. A run of hidden body text is one unit however much markup cuts it up,
 * so an instruction split by `<b>`, `<br>` or `<li>` is scored as the sentence an agent reads. Only visible
 * text ends a run: a hidden attribute or comment in the middle is its own unit and leaves the run open.
 */
function findingUnits(segments: readonly Segment[]): number[][] {
  const units: number[][] = [];
  let run: number[] | null = null;
  segments.forEach((segment, index) => {
    if (segment.hidden && segment.channel === 'text') {
      if (run === null) {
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

function findingFor(parts: readonly Segment[], segmentIndex: number): Omit<Finding, 'id'> | null {
  const [first] = parts;
  if (first === undefined) return null;
  const raw = parts.map((part) => part.text).join(' ');
  const hits = findInvisible(raw);
  if (!first.hidden && hits.length === 0) return null;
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
  const scoredText = [first.hidden ? text : '', decoded ?? ''].join(' ').trim();
  const scored = scoreText(scoredText, techniques.map((hiding) => hiding.technique));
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

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => word !== '').length;
}

/**
 * Computes the human view and the agent view of `content` and lists the text only the agent gets.
 * Performs no network access unless `options.fetcher` is given.
 */
export async function scan(content: string, options: ScanOptions = {}): Promise<ScanResult> {
  const { result } = await segmentsOf(content, options);
  const findings = findingUnits(result.segments)
    .map((unit) => findingFor(unit.map((index) => result.segments[index]).filter((segment) => segment !== undefined), unit[0] ?? 0))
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
    summary: { high: count('high'), warn: count('warn'), info: count('info') },
  };
}

/** `clean`, plus the notes the pipeline recorded (skipped stylesheets and the like) for the CLI to print on stderr. */
export async function cleanWithNotes(content: string, options: CleanOptions = {}): Promise<{ text: string; notes: string[] }> {
  const { result } = await segmentsOf(content, options);
  return { text: stripInvisible(renderText(result.segments, null)), notes: result.notes };
}

/** The text a person sees, with invisible Unicode removed. Performs no network access unless given a fetcher. */
export async function clean(content: string, options: CleanOptions = {}): Promise<string> {
  return (await cleanWithNotes(content, options)).text;
}
