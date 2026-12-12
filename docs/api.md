# Library reference

```
npm i github:dtoyoda10/undertext
```

undertext is an ES module with bundled type declarations and no runtime dependencies. It needs Node.js 20 or later.

```ts
import { clean, scan, VERSION } from 'undertext';
```

Both functions take **content**, never a URL, and perform no network access unless you pass a `fetcher`.

## `clean(content, options?)`

```ts
function clean(content: string, options?: CleanOptions): Promise<string>;
```

Returns the text a person would see, with invisible Unicode removed. Blocks are separated by newlines and the result ends with one newline. Control characters no text format uses are removed first. Empty content is rejected with an `UndertextError` whose code is `input`.

```ts
import { clean } from 'undertext';

const html = await (await fetch('https://example.com/')).text();
const text = await clean(html);
```

`CleanOptions` is `format`, `source`, `baseUrl`, `fetcher`, `timeoutMs` and `notes` from `ScanOptions` below.

## `scan(content, options?)`

```ts
function scan(content: string, options?: ScanOptions): Promise<ScanResult>;
```

Computes the human view and the agent view of `content` and lists the text only the agent gets.

```ts
import { scan } from 'undertext';

const result = await scan(html, { profile: 'raw', source: 'docs/page.html' });

if (result.summary.high > 0) {
  for (const finding of result.findings) {
    if (finding.severity === 'high') console.error(finding.id, finding.text);
  }
  throw new Error('hidden instructions');
}
```

### `ScanOptions`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `format` | `'html' \| 'markdown' \| 'text'` | detected from the content | How to parse the content. Detection chooses between HTML and Markdown; pass `'text'` for plain text. |
| `profile` | `'raw' \| 'text' \| 'markdown'` | `'text'` for HTML, `'raw'` for Markdown and plain text | Which agent profile the word count and summary use. See [profiles.md](profiles.md). |
| `source` | `string` | `'<string>'` | A label stored in the result. |
| `baseUrl` | `string` | none | Base for resolving linked stylesheets. |
| `fetcher` | `Fetcher` | none | Used to fetch linked stylesheets. Without it nothing is fetched and skipped stylesheets are recorded in `notes`. |
| `timeoutMs` | `number` | `20000` | Time budget for parsing the content and building the views. Past it the content is scanned as plain text and a note is added to `notes`. |
| `notes` | `string[]` | none | Notes about how the content was obtained, placed first in the result's `notes`. The command line uses it to say that a URL answered with something other than HTML. |

### `ScanResult`

| Field | Type | Meaning |
|---|---|---|
| `version` | `string` | The undertext version that produced the result. |
| `source` | `string` | The label passed in `options.source`. |
| `format` | `InputFormat` | The format the content was parsed as. |
| `profile` | `Profile` | The selected agent profile. |
| `humanWords` | `number` | Words in the segments a person sees. |
| `agentWords` | `number` | Words in the segments the selected profile contains, plus the words decoded from invisible characters in them. |
| `segments` | `Segment[]` | Every run of text, in document order. |
| `findings` | `Finding[]` | Every hidden text in any profile, sorted by severity (high first), then document order. |
| `summary` | `{ high, warn, info, addressesAi }` | Counts of the findings whose `profiles` include the selected profile. `addressesAi` counts the `info` findings that carry the `addresses-ai` signal: hidden text that speaks to an AI without asking anything of it. |
| `notes` | `string[]` | Non-fatal problems, such as a stylesheet that was skipped or could not be parsed. |

`findings` holds findings for every profile. To get the ones the selected profile contains, filter on `finding.profiles.includes(result.profile)`; `summary` already does.

### `Segment`

One run of text. The human view is the segments with `hidden === false`; the agent view is the segments whose `profiles` include the selected profile.

| Field | Type | Meaning |
|---|---|---|
| `text` | `string` | The text, with runs of whitespace collapsed. |
| `channel` | `'text' \| 'comment' \| 'attribute' \| 'meta'` | Where in the markup it came from. |
| `hidden` | `boolean` | True when a person looking at the rendered page would not see it. |
| `techniques` | `Hiding[]` | Why it is hidden, including reasons inherited from ancestors. |
| `profiles` | `Profile[]` | The agent profiles that contain it. |
| `location` | `SourceLocation \| null` | Position in the source; null for Markdown and plain-text input. |
| `blockStart` | `boolean` | True when it starts a new block. |

### `Finding`

A segment yields a finding when it is hidden or contains invisible Unicode. Whitespace-only hidden text yields nothing.

| Field | Type | Meaning |
|---|---|---|
| `id` | `string` | `F1`, `F2`, … in document order; stable within one result. |
| `severity` | `'info' \| 'warn' \| 'high'` | From the score. See [techniques.md](techniques.md#scoring). |
| `score` | `number` | Sum of the weights of the signals that matched. |
| `signals` | `string[]` | Ids of the signals that matched. |
| `text` | `string` | The hidden text, whitespace-collapsed, invisible characters removed. |
| `decoded` | `string \| null` | Text recovered from Unicode tag characters or variation selectors. |
| `techniques` | `Hiding[]` | How it was hidden. Each has a `technique` id and a short `detail`, such as `class gl-hidden`. |
| `channel` | `Channel` | As for the segment. |
| `profiles` | `Profile[]` | The agent profiles that contain this text. |
| `location` | `SourceLocation \| null` | `line` and `column` are 1-based; `startOffset` and `endOffset` are 0-based UTF-16 offsets. |
| `segmentIndex` | `number` | Index into `result.segments`. |

Visible text is the page's own content and is not scored. When visible text carries invisible Unicode, only the decoded payload is scored.

## Fetching linked stylesheets

A page may hide text with rules in a linked stylesheet. `scan` and `clean` read those rules only when you give them both a `baseUrl` and a `fetcher`:

```ts
type Fetcher = (url: string, limits: FetchLimits, kind?: 'page' | 'stylesheet') => Promise<FetchedResource>;

interface FetchLimits {
  timeoutMs: number; // for the whole request, redirects included
  maxBytes: number;
  maxRedirects: number;
}

interface FetchedResource {
  url: string; // final URL after redirects
  status: number;
  contentType: string | null;
  body: string;
}
```

undertext calls the fetcher once per linked stylesheet with `kind` set to `'stylesheet'` (so it can send `Accept: text/css`), for at most `MAX_LINKED_STYLESHEETS` (32) of them, passing `STYLESHEET_FETCH_LIMITS` (5 s, 1 MB, 3 redirects). The fetcher is expected to enforce the limits it is given and to reject when one is breached. A rejection is recorded in `result.notes`; it does not fail the scan.

The capped fetcher the command line uses is not part of the library in this version, so you supply your own. A minimal one:

```ts
import { scan, UndertextError, type Fetcher } from 'undertext';

const fetcher: Fetcher = async (url, limits) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(limits.timeoutMs) });
  if (!response.ok) throw new UndertextError('fetch', `cannot fetch ${url}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > limits.maxBytes) {
    throw new UndertextError('fetch', `cannot fetch ${url}: response larger than ${limits.maxBytes} bytes`);
  }
  return {
    url: response.url,
    status: response.status,
    contentType: response.headers.get('content-type'),
    body: new TextDecoder().decode(bytes),
  };
};

const pageUrl = 'https://example.com/';
const html = await (await fetch(pageUrl)).text();
const result = await scan(html, { source: pageUrl, baseUrl: pageUrl, fetcher });
```

This sketch buffers the whole body before checking its size and lets `fetch` follow redirects on its own, ignoring `maxRedirects`. The command line's fetcher reads the body as a stream and stops at the cap, and follows redirects itself so it can refuse a hop to anything other than `http` or `https`, or to a loopback, link-local or private address. That address check is not part of the library, so do the same if you fetch pages you do not trust.

## Errors

Expected failures are thrown as `UndertextError` (both classes are exported):

```ts
class UndertextError extends Error {
  readonly code: 'usage' | 'input' | 'fetch';
  readonly hint: string | null; // one actionable sentence
}
```

`PrivateNetworkError` is a subclass with code `fetch`. The command line's fetcher throws it for a stylesheet on a loopback or private address; when your own fetcher throws it, `scan` and `clean` count those stylesheets in one note instead of one note each.

`scan` and `clean` reject empty content with code `input`. Content that does not look like text (many undecodable or control characters) is scanned anyway and flagged in `notes`.

`scan` and `clean` never throw on malformed HTML, CSS or Markdown: the parser recovers, a stylesheet that cannot be parsed contributes no rules and adds a note, and a selector that cannot be matched is skipped.

## Other exports

| Export | Value |
|---|---|
| `VERSION` | The package version, as a string. |
| `SEVERITY_ORDER` | `['info', 'warn', 'high']`, for comparing severities. |
| `DEFAULT_FETCH_LIMITS` | `{ timeoutMs: 10_000, maxBytes: 5_000_000, maxRedirects: 5 }` |
| `STYLESHEET_FETCH_LIMITS` | `{ timeoutMs: 5_000, maxBytes: 1_000_000, maxRedirects: 3 }` |
| `MAX_LINKED_STYLESHEETS` | `32` |
| `DEFAULT_SCAN_TIMEOUT_MS` | `20_000`, the default for `timeoutMs`. |

Types: `Severity`, `InputFormat`, `Profile`, `TechniqueId`, `Hiding`, `SourceLocation`, `Channel`, `Segment`, `Finding`, `ScanSummary`, `ScanResult`, `FetchLimits`, `FetchedResource`, `Fetcher`, `ScanOptions`, `CleanOptions`, `ErrorCode`.
