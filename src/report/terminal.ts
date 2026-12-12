import type { Finding, Profile, ScanResult, Severity } from '../types.js';
import { ALL_CLEAR_LINE, LIMITS_LINE, SEVERITY_WORD, addressedLine, headline, hidingLabel, scrub, severityAtLeast, splitByProfile, truncate } from './shared.js';

export interface TerminalOptions {
  color: boolean;
  /** Lowest severity to list. Default output uses `warn`; `--all` uses `info`. */
  minSeverity: Severity;
}

const RESET = '\u001B[0m';
const SEVERITY_COLOR: Record<Severity, string | null> = { high: '\u001B[31m', warn: '\u001B[33m', info: null };
const DIM = '\u001B[2m';

/** Widest first: `raw` contains everything `markdown` does, which contains everything `text` does. */
const WIDEST_FIRST: readonly Profile[] = ['raw', 'markdown', 'text'];

function quote(text: string): string {
  return `"${truncate(scrub(text))}"`;
}

function findingLines(finding: Finding, color: boolean): string[] {
  const code = color ? SEVERITY_COLOR[finding.severity] : null;
  const word = SEVERITY_WORD[finding.severity];
  const where = finding.location === null ? '' : `  line ${finding.location.line}`;
  const lines = [`  ${code === null ? word : `${code}${word}${RESET}`}  ${scrub(finding.id)}${where}`, `  ${quote(finding.text)}`];
  if (finding.decoded !== null) lines.push(`  decoded: ${quote(finding.decoded)}`);
  lines.push(
    finding.techniques.length === 0
      ? // Only the timed-out fallback reports a finding with no technique: nothing says whether a person sees the line.
        '  not known to be hidden: the structure was not analysed, so you may see this line too'
      : `  hidden by ${scrub(hidingLabel(finding.techniques))}: invisible to you, read by your agent`,
  );
  if (finding.signals.length > 0) lines.push(`  signals: ${scrub(finding.signals.join(', '))}`);
  return lines;
}

/** The all-clear is said only when nothing hidden addresses an AI at all, not when it merely stays below warn. */
function countLine(result: ScanResult, flagged: number, listsInfo: boolean): string {
  if (flagged > 0) return `${flagged} hidden ${flagged === 1 ? 'block addresses' : 'blocks address'} AI agents:`;
  const addressed = addressedLine(result);
  if (addressed === null) return ALL_CLEAR_LINE;
  return listsInfo ? addressed : `${addressed} Show ${result.summary.addressesAi === 1 ? 'it' : 'them'} with --all.`;
}

export function renderTerminal(result: ScanResult, options: TerminalOptions): string {
  const { inProfile, elsewhere } = splitByProfile(result);
  const flagged = inProfile.filter((finding) => finding.severity !== 'info').length;
  const listed = inProfile.filter((finding) => severityAtLeast(finding.severity, options.minSeverity));

  const lines = [scrub(result.source), headline(result)];
  lines.push(countLine(result, flagged, options.minSeverity === 'info'));
  for (const finding of listed) lines.push('', ...findingLines(finding, options.color));
  lines.push('');

  const routine = inProfile.length - flagged;
  if (options.minSeverity === 'warn' && routine > 0) {
    // "more" only makes sense when something was listed above it.
    const more = flagged > 0 ? 'more ' : '';
    lines.push(`${routine} ${more}hidden ${routine === 1 ? 'span' : 'spans'} did not match the instruction lexicon. Show them with --all.`);
  }

  const elsewhereFlagged = elsewhere.filter((finding) => finding.severity !== 'info');
  const widest = WIDEST_FIRST.find((profile) => elsewhereFlagged.some((finding) => finding.profiles.includes(profile)));
  if (widest !== undefined) {
    const count = elsewhereFlagged.length;
    lines.push(`${count} more at warn or above ${count === 1 ? 'appears' : 'appear'} only under --profile ${widest}.`);
  }

  for (const note of result.notes) lines.push(`note: ${scrub(note)}`);
  lines.push(options.color ? `${DIM}${LIMITS_LINE}${RESET}` : LIMITS_LINE);
  return `${lines.join('\n')}\n`;
}
