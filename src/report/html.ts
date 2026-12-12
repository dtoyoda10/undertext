import type { ScanResult } from '../types.js';

/** One self-contained HTML document: no external references, no script that evaluates page content. */
export function renderHtml(result: ScanResult): string {
  void result;
  throw new Error('not implemented');
}
