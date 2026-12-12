import type { InputFormat } from '../types.js';

export interface FormatHints {
  /** File name or URL path. */
  name?: string;
  contentType?: string | null;
  content: string;
}

const EXTENSIONS: Readonly<Record<string, InputFormat>> = {
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  txt: 'text',
};

const SNIFF_LENGTH = 2048;
const DOCUMENT_MARKERS = ['<!doctype html', '<html', '<head', '<body'];
const COMMON_TAG = /<(div|p|span|a|section|script|style|meta|link|h[1-6])[\s>]/g;
const MIN_COMMON_TAGS = 3;

function formatFromName(name: string | undefined): InputFormat | null {
  if (name === undefined) return null;
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return extension === undefined ? null : (EXTENSIONS[extension] ?? null);
}

function sniff(content: string): InputFormat {
  const head = content.slice(0, SNIFF_LENGTH).toLowerCase();
  if (DOCUMENT_MARKERS.some((marker) => head.includes(marker))) return 'html';
  return (head.match(COMMON_TAG)?.length ?? 0) >= MIN_COMMON_TAGS ? 'html' : 'markdown';
}

/** Content type first, then the name's extension, then a sniff of the content. */
export function detectFormat(hints: FormatHints): InputFormat {
  const contentType = hints.contentType?.trim().toLowerCase() ?? '';
  if (contentType.startsWith('text/html') || contentType.startsWith('application/xhtml+xml')) return 'html';
  if (contentType.startsWith('text/markdown')) return 'markdown';
  const named = formatFromName(hints.name);
  if (contentType.startsWith('text/plain')) return named ?? 'text';
  return named ?? sniff(hints.content);
}
