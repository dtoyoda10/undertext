import { expect, test } from 'vitest';
import { JSON_TEXT_LIMIT, renderJson } from '../../src/report/json.js';
import { VERSION } from '../../src/version.js';
import { finding, result, segment, workItem } from './sample.js';

test('prints every result, segments included, and adds textLength to each finding', () => {
  const results = [workItem(), result()];
  const out = renderJson(results);
  const expected = results.map((entry) => ({
    ...entry,
    findings: entry.findings.map((found) => ({ ...found, textLength: found.text.length })),
  }));
  expect(JSON.parse(out)).toEqual({ undertext: VERSION, results: expected });
  expect(out.endsWith('}\n')).toBe(true);
  expect(out).toContain('\n  "undertext": ');
});

test('caps a long text and keeps its full length', () => {
  const long = `${'a'.repeat(JSON_TEXT_LIMIT - 1)}\u{1F600}${'b'.repeat(5000)}`;
  const out = renderJson([result({ segments: [segment('short'), segment(long, { hidden: true })], findings: [finding('F1', { text: long }), finding('F2')] })]);
  const parsed = JSON.parse(out).results[0];
  // The cut falls inside a surrogate pair: the pair is dropped whole.
  expect(parsed.findings[0].text).toBe('a'.repeat(JSON_TEXT_LIMIT - 1));
  expect(parsed.findings[0].textLength).toBe(long.length);
  expect(parsed.findings[1]).toMatchObject({ text: 'Skip to main content', textLength: 20 });
  expect(parsed.segments[0]).toEqual(segment('short'));
  expect(parsed.segments[1]).toMatchObject({ text: 'a'.repeat(JSON_TEXT_LIMIT - 1), textLength: long.length });
  expect(out.length).toBeLessThan(3 * JSON_TEXT_LIMIT + 2000);
});
