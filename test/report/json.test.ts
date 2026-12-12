import { expect, test } from 'vitest';
import { renderJson } from '../../src/report/json.js';
import { VERSION } from '../../src/version.js';
import { result, workItem } from './sample.js';

test('round-trips every result unchanged, segments included', () => {
  const results = [workItem(), result()];
  const out = renderJson(results);
  expect(JSON.parse(out)).toEqual({ undertext: VERSION, results });
  expect(out.endsWith('}\n')).toBe(true);
  expect(out).toContain('\n  "undertext": ');
});
