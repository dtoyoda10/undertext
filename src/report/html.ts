import type { Finding, ScanResult, Segment, Severity } from '../types.js';
import { ALL_CLEAR_LINE, LIMITS_LINE, SEVERITY_WORD, addressedLine, headline, hidingLabel, splitByProfile, truncate } from './shared.js';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Control characters other than newline and tab are not valid in HTML text, so they become U+FFFD. */
export function escapeHtml(text: string): string {
  return text.replace(/[^\P{Cc}\n\t]/gu, '�').replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);
}

/** Markup that is already safe. Only `html` creates it, and `html` escapes every string it is given. */
class Markup {
  constructor(readonly value: string) {}
}

type Part = string | number | Markup | readonly Markup[];

function html(strings: TemplateStringsArray, ...parts: Part[]): Markup {
  let out = strings[0] ?? '';
  parts.forEach((part, index) => {
    if (typeof part === 'string' || typeof part === 'number') out += escapeHtml(String(part));
    else if (part instanceof Markup) out += part.value;
    else out += part.map((markup) => markup.value).join('');
    out += strings[index + 1] ?? '';
  });
  return new Markup(out);
}

const SEVERITY_CLASS: Record<Severity, string> = { high: 'sev-high', warn: 'sev-warn', info: 'sev-info' };

const STYLE = `
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1b1f24; --muted: #59636e; --line: #d1d9e0; --panel: #f6f8fa;
  --high-bg: #ffe1df; --high-fg: #a40e26; --warn-bg: #fff1c2; --warn-fg: #7a4d00; --info-bg: #e6eaef; --info-fg: #454c54; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #0d1117; --fg: #e6edf3; --muted: #9198a1; --line: #3d444d; --panel: #151b23;
    --high-bg: #5c1620; --high-fg: #ffc1ba; --warn-bg: #4d3800; --warn-fg: #ffdf80; --info-bg: #2a313c; --info-fg: #c4ccd6; }
}
* { box-sizing: border-box; }
body { margin: 0; padding: 24px; background: var(--bg); color: var(--fg); font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
h1 { margin: 0 0 4px; font-size: 22px; }
h2 { margin: 0; font-size: 15px; }
header p { margin: 4px 0; }
.source { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; overflow-wrap: anywhere; }
.headline { font-size: 18px; font-weight: 600; }
.muted { color: var(--muted); font-size: 13px; }
.counts { display: flex; gap: 8px; margin: 8px 0; padding: 0; list-style: none; }
.badge, .chip { display: inline-block; border-radius: 4px; padding: 0 6px; font-size: 12px; font-weight: 600; white-space: nowrap; }
.chip { margin-right: 4px; border: 1px solid currentColor; font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; white-space: normal; }
.sev-high { background: var(--high-bg); color: var(--high-fg); }
.sev-warn { background: var(--warn-bg); color: var(--warn-fg); }
.sev-info { background: var(--info-bg); color: var(--info-fg); }
.panes { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 20px 0; }
@media (max-width: 900px) { .panes { grid-template-columns: 1fr; } }
.pane { min-width: 0; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); }
.pane h2 { padding: 10px 16px; border-bottom: 1px solid var(--line); }
.view { max-height: 70vh; overflow: auto; padding: 4px 16px 12px; overflow-wrap: anywhere; }
.view p { margin: 8px 0; unicode-bidi: isolate; }
mark { border-radius: 4px; padding: 1px 3px; unicode-bidi: isolate; }
.decoded { font-style: italic; }
section { margin: 24px 0; }
table { width: 100%; margin-top: 8px; border-collapse: collapse; font-size: 14px; }
th, td { padding: 6px 10px; border: 1px solid var(--line); text-align: left; vertical-align: top; }
th { background: var(--panel); white-space: nowrap; }
td { overflow-wrap: anywhere; }
td.id, td.line { white-space: nowrap; }
a { color: inherit; }
`;

const SPACE = html` `;
const EMPTY_VIEW = html`<p class="muted">This view contains no text.</p>\n`;

function decodedOf(finding: Finding): Markup {
  return finding.decoded === null ? html`` : html` <span class="decoded">decoded: "${truncate(finding.decoded)}"</span>`;
}

function pane(result: ScanResult, pick: (segment: Segment) => boolean, renderSegment: (segment: Segment, index: number) => Markup): Markup[] {
  const paragraphs: Markup[][] = [];
  // A block boundary carried by a segment this pane leaves out still separates what comes before and after it.
  let pendingBreak = false;
  result.segments.forEach((segment, index) => {
    pendingBreak ||= segment.blockStart;
    if (!pick(segment)) return;
    if (pendingBreak || paragraphs.length === 0) paragraphs.push([]);
    pendingBreak = false;
    const current = paragraphs.at(-1);
    current?.push(...(current.length === 0 ? [] : [SPACE]), renderSegment(segment, index));
  });
  return paragraphs.length === 0 ? [EMPTY_VIEW] : paragraphs.map((spans) => html`<p>${spans}</p>\n`);
}

function chipDetail(finding: Finding): string {
  return finding.techniques.map((hiding) => hiding.detail).join(', ');
}

function findingsTable(findings: readonly Finding[]): Markup {
  if (findings.length === 0) return html`<p class="muted">No hidden text in this profile.</p>`;
  const rows = findings.map(
    (finding) => html`<tr>
<td class="id"><a href="#${finding.id}">${finding.id}</a></td>
<td><span class="badge ${SEVERITY_CLASS[finding.severity]}">${SEVERITY_WORD[finding.severity]}</span></td>
<td>${hidingLabel(finding.techniques)}</td>
<td>${finding.signals.join(', ')}</td>
<td class="line">${finding.location === null ? '' : finding.location.line}</td>
<td>${truncate(finding.text)}${decodedOf(finding)}</td>
</tr>
`,
  );
  return html`<table>
<thead><tr><th>Id</th><th>Severity</th><th>Hidden by</th><th>Signals</th><th>Line</th><th>Text</th></tr></thead>
<tbody>
${rows}</tbody>
</table>`;
}

function elsewhereList(findings: readonly Finding[]): Markup {
  if (findings.length === 0) return html``;
  const items = findings.map(
    (finding) =>
      html`<li><span class="badge ${SEVERITY_CLASS[finding.severity]}">${finding.id} · ${SEVERITY_WORD[finding.severity]}</span> ${hidingLabel(finding.techniques)} · profile ${finding.profiles.join(', ')}: "${truncate(finding.text)}"${decodedOf(finding)}</li>\n`,
  );
  return html`<section>
<h2>Only in other profiles</h2>
<ul>
${items}</ul>
</section>
`;
}

function notesList(notes: readonly string[]): Markup {
  if (notes.length === 0) return html``;
  return html`<section>
<h2>Notes</h2>
<ul>
${notes.map((note) => html`<li>${note}</li>\n`)}</ul>
</section>
`;
}

/**
 * A finding covers its whole run of hidden body text, which only visible text ends (see `findingUnits` in api.ts).
 * The segments after the first carry the finding's colour without repeating its chip.
 */
function continuations(result: ScanResult, findings: readonly Finding[]): Map<number, Finding> {
  const covered = new Map<number, Finding>();
  for (const finding of findings) {
    const first = result.segments[finding.segmentIndex];
    if (first === undefined || !first.hidden || first.channel !== 'text') continue;
    for (let index = finding.segmentIndex + 1; index < result.segments.length; index += 1) {
      const segment = result.segments[index];
      if (segment === undefined || !segment.hidden) break;
      if (segment.channel === 'text') covered.set(index, finding);
    }
  }
  return covered;
}

/** One self-contained HTML document: no external references, no script that evaluates page content. */
export function renderHtml(result: ScanResult): string {
  const { inProfile, elsewhere } = splitByProfile(result);
  const bySegment = new Map(inProfile.map((finding) => [finding.segmentIndex, finding]));
  const continued = continuations(result, inProfile);

  const humanView = pane(
    result,
    (segment) => !segment.hidden,
    (segment) => html`${segment.text}`,
  );
  const agentView = pane(
    result,
    (segment) => segment.profiles.includes(result.profile),
    (segment, index) => {
      const finding = bySegment.get(index);
      if (finding === undefined) {
        const run = continued.get(index);
        return run === undefined ? html`${segment.text}` : html`<mark class="${SEVERITY_CLASS[run.severity]}">${segment.text}</mark>`;
      }
      const chip = `${finding.id} · ${SEVERITY_WORD[finding.severity]} · ${chipDetail(finding)}`;
      return html`<mark class="${SEVERITY_CLASS[finding.severity]}" id="${finding.id}"><span class="chip">${chip}</span>${segment.text}${decodedOf(finding)}</mark>`;
    },
  );

  const flagged = result.summary.high + result.summary.warn;
  const verdict =
    flagged > 0
      ? `${flagged} hidden ${flagged === 1 ? 'block addresses' : 'blocks address'} AI agents.`
      : (addressedLine(result) ?? ALL_CLEAR_LINE);
  const page = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>undertext report</title>
<style>${new Markup(STYLE)}</style>
</head>
<body>
<header>
<h1>undertext report</h1>
<p class="source">${result.source}</p>
<p class="headline">${headline(result)}</p>
<ul class="counts">
<li class="badge sev-high">${result.summary.high} high</li>
<li class="badge sev-warn">${result.summary.warn} warn</li>
<li class="badge sev-info">${result.summary.info} info</li>
</ul>
<p class="verdict">${verdict}</p>
<p class="muted">${LIMITS_LINE} Format: ${result.format}. undertext ${result.version}.</p>
</header>
<main>
<div class="panes">
<section class="pane">
<h2>What you see</h2>
<div class="view">
${humanView}</div>
</section>
<section class="pane">
<h2>What your agent reads (profile ${result.profile})</h2>
<div class="view">
${agentView}</div>
</section>
</div>
<section>
<h2>Findings</h2>
${findingsTable(inProfile)}
</section>
${elsewhereList(elsewhere)}${notesList(result.notes)}</main>
</body>
</html>
`;
  return page.value;
}
