import { lookup } from 'node:dns/promises';
import type { FetchLimits, FetchedResource, Fetcher, ResourceKind } from '../types.js';
import { PrivateNetworkError, UndertextError } from '../types.js';
import { VERSION } from '../version.js';
import { classifyAddress } from './address.js';
import { charsetOf, decodeBytes } from './decode.js';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
/**
 * What a browser sends. A page request that also invites Markdown makes some sites answer with Markdown, and then
 * the HTML a person sees is never analysed.
 */
const ACCEPT: Record<ResourceKind, string> = {
  page: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  stylesheet: 'text/css,*/*;q=0.1',
};
const GENERIC_HINT = 'check the URL, or save the page and pass the file path';
const SCHEME_HINT = 'only http and https URLs are fetched';
const PRIVATE_HINT = 'pass --allow-private-network to let a scan reach loopback and private addresses';

/** Every address a host name resolves to. */
export type HostLookup = (hostname: string) => Promise<string[]>;

export interface FetcherOptions {
  /** Fetch loopback, link-local and private addresses whatever page asks for them. Default false. */
  allowPrivateNetwork?: boolean;
  /**
   * The URL the user asked for. When its own host is local or private, that host stays reachable (the user
   * typed it); every other host, and a public target's own host on later requests, must resolve to public addresses.
   */
  target?: string;
  /** Name resolution, replaceable in tests. Default: the system resolver, all addresses. */
  lookup?: HostLookup;
}

const systemLookup: HostLookup = async (hostname) => (await lookup(hostname, { all: true })).map((entry) => entry.address);

/** A request refused before it was sent because it would leave the public internet. */
class PrivateNetworkFailure extends Error {}

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[(.*)\]$/, '$1').toLowerCase();
}

/** Decides, per request, whether its host may be contacted. One guard serves one target and its sub-resources. */
function createGuard(options: FetcherOptions): (url: URL, redirected: boolean) => Promise<void> {
  const resolve = options.lookup ?? systemLookup;
  let targetHost: string | null = null;
  try {
    targetHost = options.target === undefined ? null : hostOf(new URL(options.target));
  } catch {
    targetHost = null;
  }
  /** Null until the target's host has been resolved for the first time. */
  let targetIsPrivate: boolean | null = null;

  return async (url, redirected) => {
    if (options.allowPrivateNetwork === true) return;
    const host = hostOf(url);
    const isTarget = host === targetHost;
    if (isTarget && targetIsPrivate === true) return;
    let addresses: string[];
    if (classifyAddress(host) !== null) {
      addresses = [host];
    } else {
      try {
        addresses = await resolve(host);
      } catch (error) {
        throw new FetchFailure(error instanceof Error ? error.message : String(error));
      }
    }
    // One private address among public ones is enough: the connection may use any of them.
    const refused = addresses
      .map((address) => ({ address, kind: classifyAddress(address) ?? 'reserved' }))
      .find((entry) => entry.kind !== 'public');
    if (isTarget && targetIsPrivate === null) {
      targetIsPrivate = refused !== undefined;
      if (targetIsPrivate) return;
    }
    if (refused !== undefined) {
      const where = refused.address === host ? `${host} is a ${refused.kind} address` : `${host} resolves to the ${refused.kind} address ${refused.address}`;
      throw new PrivateNetworkFailure(`${redirected ? 'redirect ' : ''}refused: ${where}`);
    }
  };
}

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

async function fetchBounded(
  start: string,
  limits: FetchLimits,
  signal: AbortSignal,
  guard: (url: URL, redirected: boolean) => Promise<void>,
  kind: ResourceKind,
): Promise<FetchedResource> {
  const headers = { 'User-Agent': `undertext/${VERSION}`, Accept: ACCEPT[kind] };
  let url = parseHttpUrl(start);
  for (let redirects = 0; ; redirects += 1) {
    await guard(url, redirects > 0);
    const response = await fetch(url, { redirect: 'manual', headers, signal });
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

/**
 * A Fetcher over global fetch: http/https only, manual redirects, byte cap, timeout, User-Agent undertext/<version>.
 * Unless `allowPrivateNetwork` is set, every request and every redirect hop has its host resolved first and is
 * refused with a PrivateNetworkError when any address is not public; see FetcherOptions.target for the exception.
 */
export function createFetcher(options: FetcherOptions = {}): Fetcher {
  const guard = createGuard(options);
  return async (url, limits, kind = 'page') => {
    const signal = AbortSignal.timeout(limits.timeoutMs);
    try {
      return await fetchBounded(url, limits, signal, guard, kind);
    } catch (error) {
      if (error instanceof PrivateNetworkFailure) throw new PrivateNetworkError(`cannot fetch ${url}: ${error.message}`, PRIVATE_HINT);
      if (error instanceof FetchFailure) throw fetchError(url, error.message, error.hint);
      if (signal.aborted) throw fetchError(url, `timed out after ${limits.timeoutMs} ms`, GENERIC_HINT);
      throw fetchError(url, describe(error), GENERIC_HINT);
    }
  };
}
