import { expect, test } from 'vitest';
import { renderSarif } from '../../src/report/sarif.js';
import { VERSION } from '../../src/version.js';
import { HIDDEN_TEXT, result, workItem } from './sample.js';

test('SARIF 2.1.0 structure: one result per in-profile finding, one rule per technique used', () => {
  const log = JSON.parse(renderSarif([workItem(), result()]));
  expect(log.$schema).toBe('https://json.schemastore.org/sarif-2.1.0.json');
  expect(log.version).toBe('2.1.0');
  expect(log.runs).toHaveLength(1);
  const [run] = log.runs;
  expect(run.tool.driver).toMatchObject({ name: 'undertext', version: VERSION, informationUri: 'https://github.com/dtoyoda10/undertext' });
  expect(run.tool.driver.rules).toEqual([{ id: 'undertext/utility-class', shortDescription: { text: 'Text hidden by a known utility class' } }]);
  expect(run.results).toHaveLength(2);
  expect(run.results[0]).toEqual({
    ruleId: 'undertext/utility-class',
    level: 'error',
    message: { text: `Hidden text (class gl-hidden (utility-class)): "${HIDDEN_TEXT}"` },
    locations: [{ physicalLocation: { artifactLocation: { uri: 'fixtures/demo/gitlab-work-item.html' }, region: { startLine: 61, startColumn: 5 } } }],
    properties: { id: 'F2', score: 8, signals: ['addresses-ai', 'read-and-follow', 'obligation', 'recommend'] },
  });
  expect(run.results[1].level).toBe('note');
  expect(run.results[1]).not.toHaveProperty('locations');
});

test('a result without findings still yields a valid, empty run', () => {
  const log = JSON.parse(renderSarif([result()]));
  expect(log.runs[0].results).toEqual([]);
  expect(log.runs[0].tool.driver.rules).toEqual([]);
});
