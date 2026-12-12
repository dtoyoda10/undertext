import type { ScanResult } from '../types.js';
import { VERSION } from '../version.js';

/** Longest `text` printed for one finding or segment. One hidden `<template>` payload can be half a megabyte. */
export const JSON_TEXT_LIMIT = 2000;

/** Cuts at the limit without splitting a surrogate pair. */
function cap(text: string): string {
  if (text.length <= JSON_TEXT_LIMIT) return text;
  const code = text.charCodeAt(JSON_TEXT_LIMIT - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? JSON_TEXT_LIMIT - 1 : JSON_TEXT_LIMIT);
}

/**
 * `text` is capped at JSON_TEXT_LIMIT characters. Every finding carries `textLength`, the full length; a segment
 * carries it only when its text was cut. The library's `scan` result is never cut.
 */
export function renderJson(results: readonly ScanResult[]): string {
  const capped = results.map((result) => ({
    ...result,
    segments: result.segments.map((segment) =>
      segment.text.length > JSON_TEXT_LIMIT ? { ...segment, text: cap(segment.text), textLength: segment.text.length } : segment,
    ),
    findings: result.findings.map((finding) => ({ ...finding, text: cap(finding.text), textLength: finding.text.length })),
  }));
  return `${JSON.stringify({ undertext: VERSION, results: capped }, null, 2)}\n`;
}
