import { readFile, stat } from 'node:fs/promises';
import type { Fetcher, InputFormat } from '../types.js';
import { DEFAULT_FETCH_LIMITS, UndertextError } from '../types.js';
import { detectFormat } from './detect.js';
import { unsupportedSchemeError } from './fetch.js';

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

const MAX_FILE_BYTES = 20 * 1024 * 1024;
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
  try {
    for await (const chunk of stdin) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  } catch (error) {
    throw new UndertextError('input', `cannot read stdin: ${errorText(error)}`, TARGET_HINT);
  }
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(Buffer.concat(chunks));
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
      'undertext reads one document at a time; pass a smaller file',
    );
  }
  return readFile(path, 'utf8').catch((error: unknown) => {
    throw fileError(path, error);
  });
}

/** `target` is an http(s) URL, a file path, or `-` for stdin. */
export async function resolveInput(target: string, options: ResolveOptions): Promise<ResolvedInput> {
  if (target === '-') {
    const content = stripBom(await readStdin(options.stdin));
    return { source: '<stdin>', content, format: options.format ?? detectFormat({ content }), baseUrl: null };
  }

  if (/^https?:\/\//i.test(target)) {
    const resource = await options.fetcher(target, DEFAULT_FETCH_LIMITS);
    const content = stripBom(resource.body);
    const format =
      options.format ?? detectFormat({ name: new URL(resource.url).pathname, contentType: resource.contentType, content });
    return { source: resource.url, content, format, baseUrl: resource.url };
  }

  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(target)?.[1];
  if (scheme !== undefined) throw unsupportedSchemeError(target, scheme.toLowerCase());

  const content = stripBom(await readDocumentFile(target));
  return { source: target, content, format: options.format ?? detectFormat({ name: target, content }), baseUrl: null };
}
