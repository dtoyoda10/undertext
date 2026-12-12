import type { ParsedDocument, StyleResolution, VisibilityMap } from '../internal.js';

export function annotateVisibility(doc: ParsedDocument, styles: StyleResolution['styles']): VisibilityMap {
  void doc;
  void styles;
  throw new Error('not implemented');
}
