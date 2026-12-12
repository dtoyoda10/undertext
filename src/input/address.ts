import { isIP } from 'node:net';

/**
 * Where an IP address can be reached from. Only `public` addresses are globally routable; every other class
 * names something on or near the machine running the scan, which a scanned page must not be able to reach.
 */
export type AddressClass = 'public' | 'loopback' | 'link-local' | 'private' | 'cgnat' | 'unique-local' | 'unspecified' | 'reserved';

type Quad = readonly [number, number, number, number];

function parseV4(text: string): Quad | null {
  const parts = text.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return null;
  const [a = 0, b = 0, c = 0, d = 0] = parts.map(Number);
  return [a, b, c, d].every((octet) => octet <= 255) ? [a, b, c, d] : null;
}

function classifyV4([a, b, c]: Quad): AddressClass {
  if (a === 0) return 'unspecified'; // 0.0.0.0/8: "this host on this network"
  if (a === 127) return 'loopback';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private'; // RFC 1918
  if (a === 169 && b === 254) return 'link-local'; // includes the cloud metadata address 169.254.169.254
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat'; // RFC 6598
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return 'reserved'; // protocol assignments, TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return 'reserved'; // benchmarking
  if ((a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return 'reserved'; // TEST-NET-2, -3
  if (a >= 224) return 'reserved'; // multicast, class E, broadcast
  return 'public';
}

/** The eight 16-bit groups of an address `net.isIP` already accepted as IPv6. */
function parseV6(text: string): number[] | null {
  let source = text;
  const lastColon = source.lastIndexOf(':');
  const tail = source.slice(lastColon + 1);
  if (tail.includes('.')) {
    const quad = parseV4(tail);
    if (quad === null) return null;
    const [a, b, c, d] = quad;
    source = `${source.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = source.split('::');
  if (halves.length > 2) return null;
  const groups = (half: string | undefined): string[] => (half === undefined || half === '' ? [] : half.split(':'));
  const head = groups(halves[0]);
  const rest = groups(halves[1]);
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const words = [...head, ...new Array<string>(missing).fill('0'), ...rest].map((group) => Number.parseInt(group, 16));
  return words.every((word) => Number.isInteger(word) && word >= 0 && word <= 0xffff) ? words : null;
}

function embeddedV4(high: number, low: number): AddressClass {
  return classifyV4([high >> 8, high & 0xff, low >> 8, low & 0xff]);
}

function classifyV6(words: readonly number[]): AddressClass {
  const [w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0, w6 = 0, w7 = 0] = words;
  const zeroPrefix = w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0;
  if (zeroPrefix && w4 === 0 && w5 === 0 && w6 === 0) {
    if (w7 === 0) return 'unspecified';
    if (w7 === 1) return 'loopback';
  }
  // Forms that carry an IPv4 address reach that IPv4 address: IPv4-mapped (::ffff:a.b.c.d), IPv4-translated
  // (::ffff:0:a.b.c.d), the deprecated IPv4-compatible (::a.b.c.d), NAT64 (64:ff9b::/96) and 6to4 (2002::/16).
  if (zeroPrefix && ((w4 === 0 && (w5 === 0xffff || w5 === 0)) || (w4 === 0xffff && w5 === 0))) return embeddedV4(w6, w7);
  if (w0 === 0x64 && w1 === 0xff9b && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) return embeddedV4(w6, w7);
  if (w0 === 0x2002) return embeddedV4(w1, w2);
  if ((w0 & 0xffc0) === 0xfe80) return 'link-local';
  if ((w0 & 0xfe00) === 0xfc00) return 'unique-local';
  if ((w0 & 0xffc0) === 0xfec0) return 'private'; // deprecated site-local
  if ((w0 & 0xff00) === 0xff00) return 'reserved'; // multicast
  if (w0 === 0x2001 && w1 === 0xdb8) return 'reserved'; // documentation
  return 'public';
}

/**
 * Classifies an IPv4 or IPv6 address literal. Brackets and a zone id (`[fe80::1%eth0]`) are accepted.
 * Null when the text is not an IP address, so a caller knows it is a name that still has to be resolved.
 */
export function classifyAddress(address: string): AddressClass | null {
  const bare = address.trim().replace(/^\[(.*)\]$/, '$1').replace(/%.*$/, '');
  const family = isIP(bare);
  if (family === 4) {
    const quad = parseV4(bare);
    return quad === null ? null : classifyV4(quad);
  }
  if (family === 6) {
    const words = parseV6(bare.toLowerCase());
    return words === null ? null : classifyV6(words);
  }
  return null;
}
