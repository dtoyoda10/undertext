import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { cleanWithNotes, scan } from '../../src/api.js';
import type { CliIo } from '../../src/cli.js';
import { main } from '../../src/cli.js';
import { listDemos } from '../../src/demo.js';
import { resolveInput } from '../../src/input/resolve.js';
import { UndertextError } from '../../src/types.js';
import { VERSION } from '../../src/version.js';
import { result, workItem } from '../report/sample.js';

// The CLI's own duties (arguments, colour, exit codes, what it hands to the pipeline) are tested against a
// stubbed pipeline; test/cli/pipeline.test.ts runs the real one.
vi.mock('../../src/api.js', () => ({ scan: vi.fn(), cleanWithNotes: vi.fn() }));
vi.mock('../../src/input/resolve.js', () => ({ resolveInput: vi.fn() }));
vi.mock('../../src/input/fetch.js', () => ({ createFetcher: () => FETCHER }));
vi.mock('../../src/demo.js', () => ({ listDemos: vi.fn() }));

const FETCHER = vi.hoisted(() => async () => ({ url: '', status: 200, contentType: null, body: '' }));

const scratch = mkdtempSync(join(tmpdir(), 'undertext-cli-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function run(argv: string[], io: Partial<CliIo> = {}) {
  let stdout = '';
  let stderr = '';
  const code = await main(argv, {
    stdin: Readable.from([]),
    stdout: (text) => void (stdout += text),
    stderr: (text) => void (stderr += text),
    env: {},
    isTTY: false,
    ...io,
  });
  return { code, stdout, stderr };
}

beforeEach(() => {
  vi.mocked(scan).mockReset().mockResolvedValue(workItem());
  vi.mocked(cleanWithNotes).mockReset().mockResolvedValue({ text: 'Visible text\n', notes: [] });
  vi.mocked(resolveInput).mockReset().mockResolvedValue({ source: 'page.html', content: '<p>x</p>', format: 'html', baseUrl: null });
  vi.mocked(listDemos)
    .mockReset()
    .mockReturnValue([
      { name: 'gitlab', title: 'Hidden block', file: '/pkg/fixtures/demo/gitlab-work-item.html', note: 'Reconstruction for demonstration.' },
      { name: 'benign', title: 'Ordinary page', file: '/pkg/fixtures/demo/benign.html', note: 'Synthetic page.' },
    ]);
});

test('no arguments: usage on stderr, exit 2', async () => {
  const { code, stdout, stderr } = await run([]);
  expect(code).toBe(2);
  expect(stdout).toBe('');
  expect(stderr).toContain('Usage:\n  undertext <target> [options]');
});

test.each([['--help'], ['-h']])('%s prints usage on stdout, exit 0', async (flag) => {
  const { code, stdout, stderr } = await run([flag]);
  expect(code).toBe(0);
  expect(stdout).toContain('undertext demo [name] [options]');
  expect(stderr).toBe('');
});

test.each([['--version'], ['-V']])('%s prints the bare version', async (flag) => {
  expect(await run([flag])).toEqual({ code: 0, stdout: `${VERSION}\n`, stderr: '' });
});

test.each([
  [['page.html', '--bogus'], 'undertext: unknown option --bogus\n  hint: run undertext --help for usage\n'],
  [['page.html', '--profile', 'nope'], 'undertext: --profile must be one of raw, text, markdown (got "nope")\n'],
  [['page.html', '--profile'], 'undertext: --profile needs a value: raw, text, markdown\n'],
  [['page.html', '--fail-on=info'], 'undertext: --fail-on must be one of warn, high (got "info")\n'],
  [['page.html', '--format', 'pdf'], 'undertext: --format must be one of html, markdown, text (got "pdf")\n'],
  [['page.html', '--html', '--json'], 'undertext: --html needs a value: <file>\n'],
  [['page.html', '--all=yes'], 'undertext: --all does not take a value\n'],
  [['page.html', '--json', '--sarif'], 'undertext: --json and --sarif cannot be combined; pick one\n'],
  [['clean', 'page.html', '--json'], 'undertext: --json does not apply to clean\n'],
  [['demo', '--format', 'html'], 'undertext: --format does not apply to demo\n'],
  [['page.html', '--list'], 'undertext: --list does not apply to a scan\n'],
  [['a.html', 'b.html'], 'undertext: expected exactly one target, got 2: a.html b.html\n  hint: scan one target per run\n'],
  [['clean'], 'undertext: missing target for clean\n  hint: pass an http(s) URL, a file path, or - for stdin\n'],
  [['--all'], 'undertext: missing target for scan\n'],
  [['demo', 'nope'], 'undertext: unknown demo "nope"\n  hint: available demos: gitlab, benign\n'],
  [['demo', 'gitlab', 'benign'], 'undertext: demo takes one name, got 2\n'],
])('usage error %j exits 2', async (argv, message) => {
  const { code, stdout, stderr } = await run(argv);
  expect(code).toBe(2);
  expect(stdout).toBe('');
  expect(stderr.startsWith(message)).toBe(true);
  expect(stderr.split('\n')).toHaveLength(3);
  expect(scan).not.toHaveBeenCalled();
});

test('scan prints the summary and exits 0 without --fail-on', async () => {
  const { code, stdout, stderr } = await run(['page.html']);
  expect(code).toBe(0);
  expect(stdout).toContain('1 hidden block addresses AI agents:');
  expect(stdout).not.toContain('Two-pane report');
  expect(stdout).not.toContain('\u001B');
  expect(stderr).toBe('');
  expect(scan).toHaveBeenCalledWith('<p>x</p>', { format: 'html', profile: undefined, source: 'page.html', baseUrl: undefined, fetcher: undefined });
});

test('--fail-on compares against the in-profile summary', async () => {
  expect((await run(['page.html', '--fail-on', 'high'])).code).toBe(1);
  expect((await run(['page.html', '--fail-on', 'warn'])).code).toBe(1);
  vi.mocked(scan).mockResolvedValue(result({ summary: { high: 0, warn: 1, info: 4 } }));
  expect((await run(['page.html', '--fail-on', 'high'])).code).toBe(0);
  expect((await run(['page.html', '--fail-on=warn'])).code).toBe(1);
  vi.mocked(scan).mockResolvedValue(result({ summary: { high: 0, warn: 0, info: 4 } }));
  expect((await run(['page.html', '--fail-on', 'warn'])).code).toBe(0);
});

test('a fetcher reaches the pipeline only for URL targets without --no-fetch-css', async () => {
  vi.mocked(resolveInput).mockResolvedValue({ source: 'https://example.com/', content: 'x', format: 'html', baseUrl: 'https://example.com/' });
  await run(['https://example.com/', '--profile', 'raw', '--format', 'html']);
  expect(resolveInput).toHaveBeenCalledWith('https://example.com/', expect.objectContaining({ format: 'html', fetcher: FETCHER }));
  expect(scan).toHaveBeenLastCalledWith('x', { format: 'html', profile: 'raw', source: 'https://example.com/', baseUrl: 'https://example.com/', fetcher: FETCHER });
  await run(['https://example.com/', '--no-fetch-css']);
  expect(vi.mocked(scan).mock.lastCall?.[1]).toMatchObject({ baseUrl: 'https://example.com/', fetcher: undefined });
  await run(['clean', 'https://example.com/']);
  expect(cleanWithNotes).toHaveBeenLastCalledWith('x', { format: 'html', baseUrl: 'https://example.com/', fetcher: FETCHER });
  await run(['clean', 'https://example.com/', '--no-fetch-css']);
  expect(vi.mocked(cleanWithNotes).mock.lastCall?.[1]).toMatchObject({ fetcher: undefined });
});

test('clean prints only the text', async () => {
  expect(await run(['clean', '-'])).toEqual({ code: 0, stdout: 'Visible text\n', stderr: '' });
  expect(resolveInput).toHaveBeenCalledWith('-', expect.anything());
});

test('clean reports what it could not check on stderr, keeping stdout for the text', async () => {
  vi.mocked(cleanWithNotes).mockResolvedValue({ text: 'Visible text\n', notes: ['skipped 1 linked stylesheet (not fetched)', 'a\u001b[31mb'] });
  expect(await run(['clean', '-'])).toEqual({
    code: 0,
    stdout: 'Visible text\n',
    stderr: 'note: skipped 1 linked stylesheet (not fetched)\nnote: a\uFFFD[31mb\n',
  });
});

test('clean never writes page-supplied control characters to stdout', async () => {
  vi.mocked(cleanWithNotes).mockResolvedValue({ text: 'hi \u001B]0;PWNED\u0007\u001B[2Jthere\r\u009B31m\u007F\n\tnext\n', notes: [] });
  expect(await run(['clean', '-'])).toEqual({
    code: 0,
    stdout: 'hi ]0;PWNED[2Jthere31m\n\tnext\n',
    stderr: 'note: removed 6 control characters\n',
  });
});

test.each([['page.html'], ['clean']])('empty input is an error, not an all-clear (%s)', async (command) => {
  vi.mocked(resolveInput).mockResolvedValue({ source: '<stdin>', content: ' \n', format: 'html', baseUrl: null });
  expect(await run(command === 'clean' ? ['clean', '-'] : ['-', '--fail-on', 'warn'])).toEqual({
    code: 3,
    stdout: '',
    stderr: 'undertext: <stdin> is empty\n  hint: an empty input usually means the download or command that produced it failed\n',
  });
  expect(scan).not.toHaveBeenCalled();
  expect(cleanWithNotes).not.toHaveBeenCalled();
});

test('binary input is scanned with a note saying the result is not meaningful', async () => {
  vi.mocked(resolveInput).mockResolvedValue({ source: 'blob.pdf', content: `%PDF-1.4 ${'\uFFFD\u0001'.repeat(20)}`, format: 'html', baseUrl: null });
  const note = 'note: input does not look like text (40 undecodable or control characters): the result is not meaningful\n';
  expect((await run(['blob.pdf'])).stdout).toContain(note);
  expect((await run(['clean', 'blob.pdf'])).stderr).toBe(note);
});

test('--json and --sarif keep stdout machine-readable', async () => {
  const json = await run(['page.html', '--json']);
  expect(JSON.parse(json.stdout).results[0].summary).toEqual({ high: 1, warn: 0, info: 1 });
  const sarif = await run(['page.html', '--sarif', '--fail-on', 'high']);
  expect(JSON.parse(sarif.stdout).version).toBe('2.1.0');
  expect(sarif.code).toBe(1);
});

test('--html writes the report and says so, on stderr when stdout is machine-readable', async () => {
  const file = join(scratch, 'report.html');
  const summary = await run(['page.html', '--html', file], { isTTY: true });
  expect(summary.stdout.endsWith(`Wrote ${file}\n`)).toBe(true);
  expect(summary.stdout).not.toContain('Two-pane report');
  expect(readFileSync(file, 'utf8')).toContain('<h1>undertext report</h1>');
  const json = await run(['page.html', '--json', `--html=${file}`]);
  expect(json.stderr).toBe(`Wrote ${file}\n`);
  expect(() => JSON.parse(json.stdout)).not.toThrow();
});

test('an unwritable --html path is an input error, exit 3', async () => {
  const file = join(scratch, 'missing-dir', 'report.html');
  const { code, stderr } = await run(['page.html', '--html', file]);
  expect(code).toBe(3);
  expect(stderr).toContain(`undertext: cannot write ${file}: `);
  expect(stderr).toContain('\n  hint: check that the directory exists and is writable\n');
});

test('colour: TTY only, NO_COLOR and --no-color win, FORCE_COLOR turns it on when piped', async () => {
  const red = '\u001B[31mHIGH';
  expect((await run(['page.html'], { isTTY: true })).stdout).toContain(red);
  expect((await run(['page.html'], { isTTY: true })).stdout.endsWith('Two-pane report: add --html report.html\n')).toBe(true);
  expect((await run(['page.html'], { isTTY: true, env: { NO_COLOR: '1' } })).stdout).not.toContain('\u001B');
  expect((await run(['page.html'], { isTTY: true, env: { NO_COLOR: '' } })).stdout).toContain(red);
  expect((await run(['page.html', '--no-color'], { isTTY: true })).stdout).not.toContain('\u001B');
  expect((await run(['page.html'], { env: { FORCE_COLOR: '1' } })).stdout).toContain(red);
  expect((await run(['page.html'], { env: { FORCE_COLOR: '0' } })).stdout).not.toContain('\u001B');
  expect((await run(['page.html'], { env: { FORCE_COLOR: '1', NO_COLOR: '1' } })).stdout).not.toContain('\u001B');
});

test('--all lists info findings', async () => {
  expect((await run(['page.html'])).stdout).not.toContain('INFO');
  expect((await run(['page.html', '--all'])).stdout).toContain('  INFO  F1');
});

test('demo scans the default fixture offline and prints its provenance first', async () => {
  const { code, stdout } = await run(['demo']);
  expect(code).toBe(0);
  expect(stdout.startsWith('demo "gitlab": Reconstruction for demonstration.\nfixture: /pkg/fixtures/demo/gitlab-work-item.html\n\n')).toBe(true);
  expect(resolveInput).toHaveBeenCalledWith('/pkg/fixtures/demo/gitlab-work-item.html', expect.anything());
  expect(scan).toHaveBeenCalledWith('<p>x</p>', { format: 'html', profile: undefined, source: 'fixtures/demo/gitlab-work-item.html' });
  const json = await run(['demo', 'benign', '--json']);
  expect(json.stderr).toBe('demo "benign": Synthetic page.\nfixture: /pkg/fixtures/demo/benign.html\n\n');
  expect(() => JSON.parse(json.stdout)).not.toThrow();
});

test('demo --list', async () => {
  expect(await run(['demo', '--list'])).toEqual({ code: 0, stdout: 'gitlab  Hidden block\nbenign  Ordinary page\n', stderr: '' });
});

test('input and fetch errors exit 3 with message and hint, scrubbed', async () => {
  vi.mocked(resolveInput).mockRejectedValue(new UndertextError('fetch', 'cannot fetch https://example.invalid/: \u001B[31mENOTFOUND', 'check the URL, or save the page and pass the file path'));
  expect(await run(['https://example.invalid/'])).toEqual({
    code: 3,
    stdout: '',
    stderr: 'undertext: cannot fetch https://example.invalid/: �[31mENOTFOUND\n  hint: check the URL, or save the page and pass the file path\n',
  });
  vi.mocked(resolveInput).mockRejectedValue(new UndertextError('input', 'no such file: nope.html'));
  expect(await run(['nope.html'])).toEqual({ code: 3, stdout: '', stderr: 'undertext: no such file: nope.html\n' });
});

test('an unexpected exception exits 70 and points at the issue tracker, without a stack', async () => {
  vi.mocked(scan).mockRejectedValue(new TypeError('boom'));
  expect(await run(['page.html'])).toEqual({
    code: 70,
    stdout: '',
    stderr: 'undertext: internal error: boom\n  please report it at https://github.com/dtoyoda10/undertext/issues\n',
  });
});
