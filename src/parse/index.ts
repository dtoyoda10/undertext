import type { ParsedDocument } from '../internal.js';
import type { InputFormat } from '../types.js';

export function parseDocument(content: string, format: InputFormat): ParsedDocument {
  void content;
  void format;
  throw new Error('not implemented');
}
