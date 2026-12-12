import type { ScanResult } from '../types.js';
import { VERSION } from '../version.js';

export function renderJson(results: readonly ScanResult[]): string {
  return `${JSON.stringify({ undertext: VERSION, results }, null, 2)}\n`;
}
