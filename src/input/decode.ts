const SNIFF_BYTES = 4096;
/** Share of byte pairs with a NUL on one side above which unlabelled bytes are taken for UTF-16. */
const UTF16_NUL_SHARE = 0.3;

function bomEncoding(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  return null;
}

/** Markup is mostly ASCII, which UTF-16 stores as a byte and a NUL. UTF-8 text has no NUL bytes at all. */
function sniffUtf16(bytes: Uint8Array): string | null {
  const pairs = Math.floor(Math.min(bytes.length, SNIFF_BYTES) / 2);
  if (pairs === 0) return null;
  let evenNuls = 0;
  let oddNuls = 0;
  for (let pair = 0; pair < pairs; pair += 1) {
    if (bytes[pair * 2] === 0) evenNuls += 1;
    if (bytes[pair * 2 + 1] === 0) oddNuls += 1;
  }
  if (oddNuls / pairs > UTF16_NUL_SHARE && evenNuls < oddNuls / 4) return 'utf-16le';
  if (evenNuls / pairs > UTF16_NUL_SHARE && oddNuls < evenNuls / 4) return 'utf-16be';
  return null;
}

/** Null when there is no label or the runtime does not know it, so the caller falls through to the next source. */
function decodeAs(bytes: Uint8Array, label: string | null): string | null {
  if (label === null) return null;
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return null;
  }
}

/** The `charset` parameter of a Content-Type header, or null. */
export function charsetOf(contentType: string | null): string | null {
  const match = /;\s*charset\s*=\s*"?([^";\s]+)/i.exec(contentType ?? '');
  return match?.[1] ?? null;
}

/**
 * Bytes to text for every input path. A byte-order mark wins, then the declared charset, then the look of the
 * bytes, then UTF-8. Decoding UTF-16 as UTF-8 yields no tags at all, which would read as a clean page.
 */
export function decodeBytes(bytes: Uint8Array, charset: string | null = null): string {
  return (
    decodeAs(bytes, bomEncoding(bytes)) ??
    decodeAs(bytes, charset) ??
    decodeAs(bytes, sniffUtf16(bytes)) ??
    new TextDecoder('utf-8').decode(bytes)
  );
}
