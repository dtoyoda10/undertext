import type { ScanResult, Severity } from '../types.js';

export interface TerminalOptions {
  color: boolean;
  /** Lowest severity to list. Default output uses `warn`; `--all` uses `info`. */
  minSeverity: Severity;
}

export function renderTerminal(result: ScanResult, options: TerminalOptions): string {
  void result;
  void options;
  throw new Error('not implemented');
}
