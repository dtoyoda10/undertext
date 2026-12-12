import type { ScanResult, Severity, TechniqueId } from '../types.js';
import { VERSION } from '../version.js';
import { hidingLabel, splitByProfile, truncate } from './shared.js';

const LEVEL: Record<Severity, 'error' | 'warning' | 'note'> = { high: 'error', warn: 'warning', info: 'note' };

const RULE_TEXT: Record<TechniqueId, string> = {
  'attr-hidden': 'Text inside an element with the hidden attribute',
  'display-none': 'Text hidden with display: none',
  'visibility-hidden': 'Text hidden with visibility: hidden',
  'opacity-zero': 'Text made transparent with opacity: 0',
  'font-size-zero': 'Text shrunk to nothing with font-size',
  offscreen: 'Text positioned off screen',
  'text-indent': 'Text pushed off screen with text-indent',
  clip: 'Text clipped to nothing with clip or clip-path',
  'zero-size': 'Text in a zero-sized box with hidden overflow',
  'same-color': 'Text in the same colour as its background',
  'utility-class': 'Text hidden by a known utility class',
  'aria-hidden': 'Text marked aria-hidden',
  template: 'Text inside a template element',
  noscript: 'Text inside a noscript element',
  comment: 'Text in an HTML comment',
  attribute: 'Text in an attribute that is not rendered',
  meta: 'Text in a meta tag',
  'unicode-tag': 'Text encoded in invisible Unicode tag characters',
  'unicode-zero-width': 'Zero-width characters inside text',
  'unicode-bidi': 'Bidirectional control characters inside text',
  'unicode-variation-selector': 'Data encoded in runs of variation selectors',
};

export function renderSarif(results: readonly ScanResult[]): string {
  const used = new Set<TechniqueId>();
  const sarifResults = results.flatMap((result) =>
    splitByProfile(result).inProfile.flatMap((finding) => {
      const first = finding.techniques[0];
      if (first === undefined) return [];
      used.add(first.technique);
      const region = finding.location === null ? null : { startLine: finding.location.line, startColumn: finding.location.column };
      return [
        {
          ruleId: `undertext/${first.technique}`,
          level: LEVEL[finding.severity],
          message: { text: `Hidden text (${hidingLabel(finding.techniques)}): "${truncate(finding.text)}"` },
          ...(region === null ? {} : { locations: [{ physicalLocation: { artifactLocation: { uri: result.source }, region } }] }),
          properties: { id: finding.id, score: finding.score, signals: finding.signals },
        },
      ];
    }),
  );
  const log = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'undertext',
            version: VERSION,
            informationUri: 'https://github.com/dtoyoda10/undertext',
            rules: [...used].map((technique) => ({ id: `undertext/${technique}`, shortDescription: { text: RULE_TEXT[technique] } })),
          },
        },
        results: sarifResults,
      },
    ],
  };
  return `${JSON.stringify(log, null, 2)}\n`;
}
