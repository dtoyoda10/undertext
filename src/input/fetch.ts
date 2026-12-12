import type { FetchLimits, FetchedResource, Fetcher } from '../types.js';
import { UndertextError } from '../types.js';
import { VERSION } from '../version.js';
import { charsetOf, decodeBytes } from './decode.js';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const REQUEST_HEADERS = {
  'User-Agent': `undertext/${VERSION}`,
  Accept: 'text/html,text/markdown,text/css,text/plain;q=0.9,*/*;q=0.5',
};
const GENERIC_HINT = 'check the URL, or save the page and pass the file path';
const SCHEME_HINT = 'only http and https URLs are fetched';

/** Carries a failure reason up to the one place that knows the URL the caller asked for. */
class FetchFailure extends Error {
  readonly hint: string;

  constructor(reason: string, hint: string = GENERIC_HINT) {
    super(reason);
    this.hint = hint;
  }
}

function fetchError(url: string, reason: string, hint: string): UndertextError {
  return new UndertextError('fetch', `cannot fetch ${url}: ${reason}`, hint);
}

/** The error for a URL whose scheme is not http or https. `scheme` is given without the trailing colon. */
export function unsupportedSchemeError(url: string, scheme: string): UndertextError {
  return fetchError(url, `unsupported URL scheme "${scheme}"`, SCHEME_HINT);
}

function parseHttpUrl(value: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    throw new FetchFailure(base === undefined ? 'invalid URL' : `invalid redirect location "${value}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    const scheme = url.protocol.slice(0, -1);
    throw new FetchFailure(
      base === undefined ? `unsupported URL scheme "${scheme}"` : `redirect to unsupported URL scheme "${scheme}"`,
      SCHEME_HINT,
    );
  }
  return url;
}

/** Node's fetch reports network failures as `TypeError: fetch failed` with the useful text on `cause`. */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause: unknown = error.cause;
  if (cause instanceof AggregateError && cause.errors[0] instanceof Error) return cause.errors[0].message;
  if (cause instanceof Error && cause.message !== '') return cause.message;
  return error.message;
}

async function readCapped(response: Response, maxBytes: number): Promise<string> {
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw new FetchFailure(`response larger than ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  return decodeBytes(Buffer.concat(chunks), charsetOf(response.headers.get('content-type')));
}

async function fetchBounded(start: string, limits: FetchLimits, signal: AbortSignal): Promise<FetchedResource> {
  let url = parseHttpUrl(start);
  for (let redirects = 0; ; redirects += 1) {
    const response = await fetch(url, { redirect: 'manual', headers: REQUEST_HEADERS, signal });
    if (REDIRECT_STATUSES.has(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (location === null) throw new FetchFailure(`HTTP ${response.status} without a Location header`);
      if (redirects >= limits.maxRedirects) throw new FetchFailure(`too many redirects (limit ${limits.maxRedirects})`);
      url = parseHttpUrl(location, url);
      continue;
    }
    if (response.status >= 400) {
      await response.body?.cancel();
      throw new FetchFailure(`HTTP ${response.status}`);
    }
    return {
      url: url.href,
      status: response.status,
      contentType: response.headers.get('content-type'),
      body: await readCapped(response, limits.maxBytes),
    };
  }
}

/** A Fetcher over global fetch: http/https only, manual redirects, byte cap, timeout, User-Agent undertext/<version>. */
export function createFetcher(): Fetcher {
  return async (url, limits) => {
    const signal = AbortSignal.timeout(limits.timeoutMs);
    try {
      return await fetchBounded(url, limits, signal);
    } catch (error) {
      if (error instanceof FetchFailure) throw fetchError(url, error.message, error.hint);
      if (signal.aborted) throw fetchError(url, `timed out after ${limits.timeoutMs} ms`, GENERIC_HINT);
      throw fetchError(url, describe(error), GENERIC_HINT);
    }
  };
}
