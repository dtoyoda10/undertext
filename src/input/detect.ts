import type { InputFormat } from '../types.js';

export interface FormatHints {
  /** File name or URL path. */
  name?: string;
  contentType?: string | null;
  content: string;
}

export function detectFormat(hints: FormatHints): InputFormat {
  void hints;
  throw new Error('not implemented');
}
