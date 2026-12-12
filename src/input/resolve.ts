import type { Fetcher, InputFormat } from '../types.js';

export interface ResolvedInput {
  /** URL (final, after redirects), file path as given, or `<stdin>`. */
  source: string;
  content: string;
  format: InputFormat;
  /** Set for URL inputs only. */
  baseUrl: string | null;
}

export interface ResolveOptions {
  /** Overrides detection. */
  format?: InputFormat;
  fetcher: Fetcher;
  stdin: NodeJS.ReadableStream;
}

/** `target` is an http(s) URL, a file path, or `-` for stdin. */
export async function resolveInput(target: string, options: ResolveOptions): Promise<ResolvedInput> {
  void target;
  void options;
  throw new Error('not implemented');
}
