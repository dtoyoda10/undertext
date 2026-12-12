import { readFile, stat } from 'node:fs/promises';
import type { Fetcher, InputFormat } from '../types.js';
import { DEFAULT_FETCH_LIMITS, UndertextError } from '../types.js';
import { decodeBytes } from './decode.js';
import { detectFormat } from './detect.js';
import { unsupportedSchemeError } from './fetch.js';

export interface ResolvedInput {
  /** URL (final, after redirects), file path as given, or `<stdin>`. */
  source: string;
  content: string;
  format: InputFormat;
  /** Set for URL inputs only. */
  baseUrl: string | null;
  /** Things the user should know about how the input was obtained, e.g. a URL that did not answer with HTML. */
  notes: string[];
}

export interface ResolveOptions {
  /** Overrides detection. */
  format?: InputFormat;
  fetcher: Fetcher;
  stdin: NodeJS.ReadableStream;
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const SIZE_HINT = 'undertext reads one document at a time; pass a smaller file';
const TARGET_HINT = 'pass a file path, an http(s) URL, or - for stdin';

function stripBom(text: string): string {
  return text.startsWith('﻿') ? text.slice(1) : text;
}

function errorCode(error: unknown): string | null {
  const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
  return typeof code === 'string' ? code : null;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readStdin(stdin: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  let received = 0;
  try {
    for await (const chunk of stdin) {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      received += bytes.byteLength;
      if (received > MAX_FILE_BYTES) break;
      chunks.push(bytes);
    }
  } catch (error) {
    throw new UndertextError('input', `cannot read stdin: ${errorText(error)}`, TARGET_HINT);
  }
  if (received > MAX_FILE_BYTES) throw new UndertextError('input', 'stdin is larger than 20 MB', SIZE_HINT);
  return decodeBytes(Buffer.concat(chunks));
}

function fileError(path: string, error: unknown): UndertextError {
  if (errorCode(error) === 'ENOENT') return new UndertextError('input', `no such file: ${path}`, TARGET_HINT);
  return new UndertextError('input', `cannot read ${path}: ${errorText(error)}`, 'check that the path is a readable file');
}

async function readDocumentFile(path: string): Promise<string> {
  const stats = await stat(path).catch((error: unknown) => {
    throw fileError(path, error);
  });
  if (stats.isDirectory()) {
    throw new UndertextError('input', `${path} is a directory`, 'directories are not supported in this version; pass one file');
  }
  if (stats.size > MAX_FILE_BYTES) {
    throw new UndertextError(
      'input',
      `${path} is larger than 20 MB (${stats.size.toLocaleString('en-US')} bytes)`,
      SIZE_HINT,
    );
  }
  const bytes = await readFile(path).catch((error: unknown) => {
    throw fileError(path, error);
  });
  return decodeBytes(bytes);
}

const DOCUMENT_PATH = /\.(?:md|mdx|markdown|txt|text)$/i;
const HTML_TYPE = /^(?:text\/html|application\/xhtml\+xml)$/;

/**
 * A page URL that answers with something other than HTML was not analysed as the page a browser shows. A URL that
 * names a Markdown or text file is exactly what was asked for and needs no note.
 */
function negotiationNotes(url: string, contentType: string | null, format: InputFormat): string[] {
  const type = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (type === '' || HTML_TYPE.test(type) || DOCUMENT_PATH.test(new URL(url).pathname)) return [];
  return [`the server answered with ${type}, not HTML: analysed as ${format}, which may differ from the page a browser shows`];
}

/** `target` is an http(s) URL, a file path, or `-` for stdin. */
export async function resolveInput(target: string, options: ResolveOptions): Promise<ResolvedInput> {
  if (target === '-') {
    const content = await readStdin(options.stdin);
    return { source: '<stdin>', content, format: options.format ?? detectFormat({ content }), baseUrl: null, notes: [] };
  }

  if (/^https?:\/\//i.test(target)) {
    const resource = await options.fetcher(target, DEFAULT_FETCH_LIMITS);
    const content = stripBom(resource.body);
    const format =
      options.format ?? detectFormat({ name: new URL(resource.url).pathname, contentType: resource.contentType, content });
    return { source: resource.url, content, format, baseUrl: resource.url, notes: negotiationNotes(resource.url, resource.contentType, format) };
  }

  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(target)?.[1];
  if (scheme !== undefined) throw unsupportedSchemeError(target, scheme.toLowerCase());

  const content = await readDocumentFile(target);
  return { source: target, content, format: options.format ?? detectFormat({ name: target, content }), baseUrl: null, notes: [] };
}
