import { resolveStyles } from './css/index.js';
import { detectFormat } from './input/detect.js';
import { parseDocument } from './parse/index.js';
import { scoreText } from './score/index.js';
import type { CleanOptions, Finding, ScanOptions, ScanResult, Segment } from './types.js';
import { SEVERITY_ORDER } from './types.js';
import { findInvisible, stripInvisible } from './unicode/index.js';
import { VERSION } from './version.js';
import { buildSegments, countWords, renderText } from './views/index.js';
import { annotateVisibility } from './visibility/index.js';

async function segmentsOf(content: string, options: ScanOptions): Promise<{ result: Omit<ScanResult, 'findings' | 'summary'> }> {
  const format = options.format ?? detectFormat({ content });
  const profile = options.profile ?? 'text';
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

function findingFor(segment: Segment, segmentIndex: number): Omit<Finding, 'id'> | null {
  const hits = findInvisible(segment.text);
  if (!segment.hidden && hits.length === 0) return null;
  const techniques = [...segment.techniques];
  for (const hit of hits) {
    if (!techniques.some((hiding) => hiding.technique === hit.kind)) {
      techniques.push({ technique: hit.kind, detail: `${hit.count} invisible character${hit.count === 1 ? '' : 's'}` });
    }
  }
  const decoded = hits.flatMap((hit) => (hit.decoded === null ? [] : [hit.decoded])).join(' ') || null;
  const text = stripInvisible(segment.text).replace(/\s+/g, ' ').trim();
  if (text === '' && decoded === null) return null;
  // Visible text is the page's own content: only what was smuggled inside it is scored.
  const scoredText = [segment.hidden ? text : '', decoded ?? ''].join(' ').trim();
  const scored = scoreText(scoredText, techniques.map((hiding) => hiding.technique));
  return {
    severity: scored.severity,
    score: scored.score,
    signals: scored.signals,
    text,
    decoded,
    techniques,
    channel: segment.channel,
    profiles: segment.profiles,
    location: segment.location,
    segmentIndex,
  };
}

/**
 * Computes the human view and the agent view of `content` and lists the text only the agent gets.
 * Performs no network access unless `options.fetcher` is given.
 */
export async function scan(content: string, options: ScanOptions = {}): Promise<ScanResult> {
  const { result } = await segmentsOf(content, options);
  const findings = result.segments
    .map((segment, index) => findingFor(segment, index))
    .filter((finding) => finding !== null)
    .map((finding, index) => ({ id: `F${index + 1}`, ...finding }))
    .sort((a, b) => SEVERITY_ORDER.indexOf(b.severity) - SEVERITY_ORDER.indexOf(a.severity) || a.segmentIndex - b.segmentIndex);
  const count = (severity: Finding['severity']) =>
    findings.filter((finding) => finding.severity === severity && finding.profiles.includes(result.profile)).length;
  return { ...result, findings, summary: { high: count('high'), warn: count('warn'), info: count('info') } };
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
