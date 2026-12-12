import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createFetcher } from '../../src/input/fetch.js';
import type { FetchLimits } from '../../src/types.js';
import { UndertextError } from '../../src/types.js';
import { VERSION } from '../../src/version.js';

const LIMITS: FetchLimits = { timeoutMs: 2000, maxBytes: 10_000, maxRedirects: 3 };
const CHUNK = Buffer.alloc(1024, 'a');
const GZIPPED_MEGABYTE = gzipSync(Buffer.alloc(1_000_000, 'a'));

let server: Server;
let origin: string;
let requests: IncomingMessage[] = [];

function redirect(response: ServerResponse, location: string, status = 302): void {
  response.writeHead(status, { Location: location }).end();
}

function handle(request: IncomingMessage, response: ServerResponse): void {
  requests.push(request);
  const url = new URL(request.url ?? '/', origin);
  const hop = /^\/(hop|slow-hop)\/(\d+)$/.exec(url.pathname);
  if (hop !== null) {
    const remaining = Number(hop[2]);
    const next = remaining === 0 ? '/page' : `/${hop[1]}/${remaining - 1}`;
    if (hop[1] === 'hop') redirect(response, next);
    else setTimeout(() => redirect(response, next), 80);
    return;
  }
  switch (url.pathname) {
    case '/page':
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<p>héllo</p>');
      return;
    case '/utf16':
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-16le' }).end(Buffer.from('<p>héllo</p>', 'utf16le'));
      return;
    case '/no-type':
      response.writeHead(200).end('plain');
      return;
    case '/missing':
      response.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>Not Found</h1>');
      return;
    case '/broken':
      response.writeHead(503).end('unavailable');
      return;
    case '/status':
      redirect(response, '/page', Number(url.searchParams.get('code')));
      return;
    case '/dir/relative':
      redirect(response, 'target');
      return;
    case '/dir/target':
      response.writeHead(200, { 'Content-Type': 'text/markdown' }).end('# relative');
      return;
    case '/to':
      redirect(response, url.searchParams.get('location') ?? '');
      return;
    case '/no-location':
      response.writeHead(302).end();
      return;
    case '/sized':
      response.writeHead(200, { 'Content-Type': 'text/plain' }).end(Buffer.alloc(Number(url.searchParams.get('bytes')), 'b'));
      return;
    case '/endless': {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      const timer = setInterval(() => response.write(CHUNK), 5);
      response.on('close', () => clearInterval(timer));
      return;
    }
    case '/gzip':
      response.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' }).end(GZIPPED_MEGABYTE);
      return;
    case '/hang':
      return;
    case '/hang-body':
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.write('<p>start');
      return;
    case '/invalid-utf8':
      response.writeHead(200, { 'Content-Type': 'text/plain' }).end(Buffer.from([0x61, 0xff, 0x62]));
      return;
    case '/bom':
      response.writeHead(200, { 'Content-Type': 'text/css' }).end(Buffer.from([0xef, 0xbb, 0xbf, 0x61]));
      return;
    default:
      response.writeHead(500).end(`unexpected path ${url.pathname}`);
  }
}

beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  requests = [];
});

const fetcher = createFetcher({ allowPrivateNetwork: true });

async function failure(url: string, limits: FetchLimits = LIMITS): Promise<UndertextError> {
  const error: unknown = await fetcher(url, limits).then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof UndertextError)) throw new Error(`expected an UndertextError, got ${String(error)}`);
  expect(error.code).toBe('fetch');
  expect(error.message.startsWith(`cannot fetch ${url}: `)).toBe(true);
  expect(error.hint).not.toBeNull();
  return error;
}

describe('createFetcher: success', () => {
  test('returns the body, status, content type and URL of a 200', async () => {
    await expect(fetcher(`${origin}/page`, LIMITS)).resolves.toEqual({
      url: `${origin}/page`,
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<p>héllo</p>',
    });
  });

  test('reports a missing content type as null', async () => {
    const resource = await fetcher(`${origin}/no-type`, LIMITS);
    expect(resource.contentType).toBeNull();
    expect(resource.body).toBe('plain');
  });

  test('identifies itself as undertext/<version> and asks for a page the way a browser does', async () => {
    await fetcher(`${origin}/page`, LIMITS);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe('GET');
    expect(requests[0]?.headers['user-agent']).toBe(`undertext/${VERSION}`);
    const accept = requests[0]?.headers.accept ?? '';
    expect(accept.startsWith('text/html,')).toBe(true);
    // Inviting Markdown makes some sites answer with it, and the HTML a person sees is then never analysed.
    expect(accept).not.toMatch(/markdown|text\/plain|text\/css/);
  });

  test('asks for a stylesheet as CSS', async () => {
    await fetcher(`${origin}/page`, LIMITS, 'stylesheet');
    expect(requests[0]?.headers.accept).toBe('text/css,*/*;q=0.1');
    await fetcher(`${origin}/page`, LIMITS, 'page');
    expect(requests[1]?.headers.accept).toMatch(/^text\/html,/);
  });

  test('decodes invalid UTF-8 with replacement characters instead of failing', async () => {
    expect((await fetcher(`${origin}/invalid-utf8`, LIMITS)).body).toBe('a�b');
  });

  test('drops a UTF-8 byte order mark', async () => {
    expect((await fetcher(`${origin}/bom`, LIMITS)).body).toBe('a');
  });
});

describe('createFetcher: charset', () => {
  test('decodes the body with the charset the Content-Type declares', async () => {
    const resource = await createFetcher({ allowPrivateNetwork: true })(`${origin}/utf16`, LIMITS);
    expect(resource.body).toBe('<p>héllo</p>');
  });
});

describe('createFetcher: HTTP errors', () => {
  test('404', async () => {
    const error = await failure(`${origin}/missing`);
    expect(error.message).toBe(`cannot fetch ${origin}/missing: HTTP 404`);
    expect(error.hint).toBe('check the URL, or save the page and pass the file path');
  });

  test('503', async () => {
    expect((await failure(`${origin}/broken`)).message).toBe(`cannot fetch ${origin}/broken: HTTP 503`);
  });

  test('a refused connection names the underlying network error', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const { port } = closed.address() as AddressInfo;
    await new Promise((resolve) => closed.close(resolve));
    expect((await failure(`http://127.0.0.1:${port}/`)).message).toContain('ECONNREFUSED');
  });
});

describe('createFetcher: redirects', () => {
  test('follows a chain as long as the cap and reports the final URL', async () => {
    const resource = await fetcher(`${origin}/hop/2`, LIMITS);
    expect(resource.url).toBe(`${origin}/page`);
    expect(resource.status).toBe(200);
    expect(resource.body).toBe('<p>héllo</p>');
    expect(requests.map((request) => request.url)).toEqual(['/hop/2', '/hop/1', '/hop/0', '/page']);
  });

  test('stops one redirect past the cap without requesting its target', async () => {
    const error = await failure(`${origin}/hop/3`);
    expect(error.message).toBe(`cannot fetch ${origin}/hop/3: too many redirects (limit 3)`);
    expect(requests.map((request) => request.url)).toEqual(['/hop/3', '/hop/2', '/hop/1', '/hop/0']);
  });

  test('a cap of zero refuses the first redirect', async () => {
    const error = await failure(`${origin}/hop/0`, { ...LIMITS, maxRedirects: 0 });
    expect(error.message).toContain('too many redirects (limit 0)');
    expect(requests).toHaveLength(1);
  });

  test.each([301, 302, 303, 307, 308])('follows status %i', async (code) => {
    expect((await fetcher(`${origin}/status?code=${code}`, LIMITS)).url).toBe(`${origin}/page`);
  });

  test('resolves a relative Location against the URL that sent it', async () => {
    const resource = await fetcher(`${origin}/dir/relative`, LIMITS);
    expect(resource.url).toBe(`${origin}/dir/target`);
    expect(resource.contentType).toBe('text/markdown');
  });

  test('sends the User-Agent on every hop', async () => {
    await fetcher(`${origin}/hop/1`, LIMITS);
    expect(requests.map((request) => request.headers['user-agent'])).toEqual(Array(3).fill(`undertext/${VERSION}`));
  });

  test.each([
    ['file:///etc/hostname', 'file'],
    ['ftp://127.0.0.1/file.html', 'ftp'],
    ['data:text/html,<p>x</p>', 'data'],
  ])('refuses a redirect to %s', async (location, scheme) => {
    const url = `${origin}/to?location=${encodeURIComponent(location)}`;
    const error = await failure(url);
    expect(error.message).toBe(`cannot fetch ${url}: redirect to unsupported URL scheme "${scheme}"`);
    expect(error.hint).toBe('only http and https URLs are fetched');
    expect(requests).toHaveLength(1);
  });

  test('a redirect without a Location header is an error', async () => {
    expect((await failure(`${origin}/no-location`)).message).toContain('HTTP 302 without a Location header');
  });
});

describe('createFetcher: scheme', () => {
  test.each([
    ['file:///etc/hostname', 'file'],
    ['ftp://example.com/a.html', 'ftp'],
    ['javascript:alert(1)', 'javascript'],
  ])('refuses %s', async (url, scheme) => {
    const error = await failure(url);
    expect(error.message).toBe(`cannot fetch ${url}: unsupported URL scheme "${scheme}"`);
    expect(error.hint).toBe('only http and https URLs are fetched');
  });

  test('refuses a string that is not a URL', async () => {
    expect((await failure('not a url')).message).toBe('cannot fetch not a url: invalid URL');
  });
});

describe('createFetcher: byte cap', () => {
  test('accepts a body of exactly maxBytes', async () => {
    expect((await fetcher(`${origin}/sized?bytes=10000`, LIMITS)).body).toHaveLength(10_000);
  });

  test('rejects a body one byte over maxBytes', async () => {
    const error = await failure(`${origin}/sized?bytes=10001`);
    expect(error.message).toBe(`cannot fetch ${origin}/sized?bytes=10001: response larger than 10000 bytes`);
  });

  test('counts decompressed bytes, so a small compressed body cannot expand past the cap', async () => {
    expect(GZIPPED_MEGABYTE.byteLength).toBeLessThan(LIMITS.maxBytes);
    expect((await failure(`${origin}/gzip`)).message).toContain('response larger than 10000 bytes');
  });

  test('aborts a stream that never ends instead of buffering it', async () => {
    const started = Date.now();
    const error = await failure(`${origin}/endless`);
    expect(error.message).toContain('response larger than 10000 bytes');
    expect(Date.now() - started).toBeLessThan(LIMITS.timeoutMs);
  });
});

describe('createFetcher: timeout', () => {
  const limits: FetchLimits = { ...LIMITS, timeoutMs: 200 };

  test('a server that never answers', async () => {
    const started = Date.now();
    const error = await failure(`${origin}/hang`, limits);
    expect(error.message).toBe(`cannot fetch ${origin}/hang: timed out after 200 ms`);
    expect(Date.now() - started).toBeLessThan(1500);
  });

  test('a body that stalls after the headers', async () => {
    expect((await failure(`${origin}/hang-body`, limits)).message).toContain('timed out after 200 ms');
  });

  test('one budget covers the whole redirect chain', async () => {
    // Four hops of 80 ms each: no single request reaches 200 ms, the chain does.
    const error = await failure(`${origin}/slow-hop/3`, { ...limits, maxRedirects: 10 });
    expect(error.message).toContain('timed out after 200 ms');
    expect(requests.length).toBeLessThan(5);
  });
});
