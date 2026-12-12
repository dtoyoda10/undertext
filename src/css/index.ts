import type { ParsedDocument, StyleOptions, StyleResolution } from '../internal.js';

export async function resolveStyles(doc: ParsedDocument, options: StyleOptions): Promise<StyleResolution> {
  void doc;
  void options;
  throw new Error('not implemented');
}
