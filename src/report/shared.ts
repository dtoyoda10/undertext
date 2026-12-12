import type { Finding, Hiding, ScanResult, Severity } from '../types.js';
import { SEVERITY_ORDER } from '../types.js';

export const LIMITS_LINE = 'Leads, not verdicts: static analysis, no JavaScript, approximate CSS cascade.';

export const ALL_CLEAR_LINE = 'No hidden text addresses an AI agent.';

const TEXT_LIMIT = 240;

export const SEVERITY_WORD: Record<Severity, string> = { high: 'HIGH', warn: 'WARN', info: 'INFO' };

export function severityAtLeast(severity: Severity, floor: Severity): boolean {
  return SEVERITY_ORDER.indexOf(severity) >= SEVERITY_ORDER.indexOf(floor);
}

/** Cuts by code point so a surrogate pair is never split. */
export function truncate(text: string): string {
  const points = Array.from(text);
  return points.length > TEXT_LIMIT ? `${points.slice(0, TEXT_LIMIT).join('')}...` : text;
}

export function hidingLabel(techniques: readonly Hiding[]): string {
  return techniques.map(({ technique, detail }) => (detail === technique ? technique : `${detail} (${technique})`)).join(', ');
}

export function headline(result: ScanResult): string {
  const human = result.humanWords.toLocaleString('en-US');
  const agent = result.agentWords.toLocaleString('en-US');
  return `You see ${human} ${result.humanWords === 1 ? 'word' : 'words'}. Your agent sees ${agent} (profile: ${result.profile}).`;
}

/**
 * Said when hidden text speaks to an AI but asks nothing of it, so it stays at info. Null when no such text exists.
 * With warn or high findings present those are the headline, and this line would only repeat the info count.
 */
export function addressedLine(result: ScanResult): string | null {
  const count = result.summary.addressesAi;
  if (count === 0) return null;
  return count === 1
    ? '1 hidden block addresses AI agents without instructing them (info).'
    : `${count} hidden blocks address AI agents without instructing them (info).`;
}

export function splitByProfile(result: ScanResult): { inProfile: Finding[]; elsewhere: Finding[] } {
  const inProfile: Finding[] = [];
  const elsewhere: Finding[] = [];
  for (const finding of result.findings) {
    (finding.profiles.includes(result.profile) ? inProfile : elsewhere).push(finding);
  }
  return { inProfile, elsewhere };
}

/**
 * Makes page-controlled text safe to print on one terminal line: whitespace runs (including newlines)
 * become one space, and every remaining control character (C0, DEL, C1, so ESC too) becomes U+FFFD.
 */
export function scrub(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/\p{Cc}/gu, '�');
}
