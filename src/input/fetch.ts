import type { Fetcher } from '../types.js';

/** A Fetcher over global fetch: http/https only, manual redirects, byte cap, timeout, User-Agent undertext/<version>. */
export function createFetcher(): Fetcher {
  throw new Error('not implemented');
}
