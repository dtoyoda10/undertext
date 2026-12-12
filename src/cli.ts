import { writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { cleanWithNotes, scan } from './api.js';
import { listDemos } from './demo.js';
import { createFetcher } from './input/fetch.js';
import { resolveInput } from './input/resolve.js';
import { renderHtml } from './report/html.js';
import { renderJson } from './report/json.js';
import { renderSarif } from './report/sarif.js';
import { scrub } from './report/shared.js';
import { renderTerminal } from './report/terminal.js';
import type { InputFormat, Profile, ScanResult } from './types.js';
import { UndertextError } from './types.js';
import { VERSION } from './version.js';

export interface CliIo {
  stdin: NodeJS.ReadableStream;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Record<string, string | undefined>;
  isTTY: boolean;
}

type Command = 'scan' | 'clean' | 'demo';

interface OptionSpec {
  commands: readonly Command[];
  /** Accepted values of an enumerated option. */
  values?: readonly string[];
  /** Name of a free-form value, e.g. `file`. An option with neither `values` nor `operand` is a switch. */
  operand?: string;
}

const EVERY_COMMAND: readonly Command[] = ['scan', 'clean', 'demo'];

const OPTIONS: Record<string, OptionSpec> = {
  '--profile': { commands: ['scan', 'demo'], values: ['raw', 'text', 'markdown'] },
  '--all': { commands: ['scan', 'demo'] },
  '--json': { commands: ['scan', 'demo'] },
  '--sarif': { commands: ['scan', 'demo'] },
  '--html': { commands: ['scan', 'demo'], operand: 'file' },
  '--fail-on': { commands: ['scan', 'demo'], values: ['warn', 'high'] },
  '--format': { commands: ['scan', 'clean'], values: ['html', 'markdown', 'text'] },
  '--no-fetch-css': { commands: ['scan', 'clean'] },
  '--allow-private-network': { commands: ['scan', 'clean'] },
  '--timeout': { commands: ['scan', 'clean'], operand: 'seconds' },
  '--list': { commands: ['demo'] },
  '--no-color': { commands: EVERY_COMMAND },
};

const USAGE = `undertext ${VERSION}: diff the text a person sees against the text an agent's fetch tool reads

Usage:
  undertext <target> [options]         scan one target: http(s) URL, file path, or - for stdin
  undertext clean <target> [options]   print only human-visible text to stdout
  undertext demo [name] [options]      scan a bundled fixture offline (default name: gitlab)
  undertext demo --list                list the bundled fixtures

Options:
  --profile raw|text|markdown   agent profile (default: text for HTML, raw otherwise)
  --all                         list info findings too (default lists warn and high)
  --json                        print JSON to stdout instead of the summary
  --sarif                       print SARIF 2.1.0 to stdout instead of the summary
  --html <file>                 also write the two-pane report to <file>
  --fail-on warn|high           exit 1 when a finding is at or above this level
  --format html|markdown|text   override input format detection (scan, clean)
  --no-fetch-css                never fetch linked stylesheets (scan, clean)
  --allow-private-network       let a page's stylesheets and redirects reach loopback and
                                private addresses (refused by default; scan, clean)
  --timeout <seconds>           time budget for analysing the structure, then fall back
                                to a plain-text scan (default: 20; scan, clean)
  --no-color                    disable ANSI colour
  -h, --help                    show this help
  -V, --version                 print the version

Exit codes: 0 completed, 1 --fail-on threshold met, 2 usage error,
            3 input could not be read or fetched, 70 internal error

Start here: undertext demo
`;

const HELP_HINT = 'run undertext --help for usage';

const MAX_TIMEOUT_SECONDS = 3600;
const ISSUES_URL = 'https://github.com/dtoyoda10/undertext/issues';

function usage(message: string, hint: string = HELP_HINT): UndertextError {
  return new UndertextError('usage', message, hint);
}

interface ParsedArgs {
  command: Command;
  /** Switches map to an empty string. */
  options: Map<string, string>;
  operands: string[];
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const options = new Map<string, string>();
  const positionals: string[] = [];
  let optionsEnded = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (optionsEnded || arg === '-' || !arg.startsWith('-')) {
      positionals.push(arg);
      continue;
    }
    if (arg === '--') {
      optionsEnded = true;
      continue;
    }
    const equals = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const spec = OPTIONS[name];
    if (spec === undefined) throw usage(`unknown option ${name}`);
    const expected = spec.values === undefined ? `<${spec.operand}>` : spec.values.join(', ');
    if (spec.values === undefined && spec.operand === undefined) {
      if (equals !== -1) throw usage(`${name} does not take a value`);
      options.set(name, '');
      continue;
    }
    let value = equals === -1 ? undefined : arg.slice(equals + 1);
    if (equals === -1) {
      const next = argv[index + 1];
      if (next !== undefined && (next === '-' || !next.startsWith('-'))) {
        value = next;
        index += 1;
      }
    }
    if (value === undefined || value === '') throw usage(`${name} needs a value: ${expected}`);
    if (spec.values !== undefined && !spec.values.includes(value)) {
      throw usage(`${name} must be one of ${expected} (got "${value}")`);
    }
    options.set(name, value);
  }

  const first = positionals[0];
  const command: Command = first === 'clean' || first === 'demo' ? first : 'scan';
  for (const name of options.keys()) {
    if (!OPTIONS[name]?.commands.includes(command)) {
      throw usage(`${name} does not apply to ${command === 'scan' ? 'a scan' : command}`);
    }
  }
  if (options.has('--json') && options.has('--sarif')) throw usage('--json and --sarif cannot be combined; pick one');
  return { command, options, operands: command === 'scan' ? positionals : positionals.slice(1) };
}

function singleTarget(args: ParsedArgs): string {
  const [target, ...extra] = args.operands;
  if (target === undefined) {
    throw usage(`missing target for ${args.command}`, 'pass an http(s) URL, a file path, or - for stdin');
  }
  if (extra.length > 0) {
    throw usage(`expected exactly one target, got ${args.operands.length}: ${args.operands.join(' ')}`, 'scan one target per run');
  }
  return target;
}

function useColor(args: ParsedArgs, io: CliIo): boolean {
  if (args.options.has('--no-color') || (io.env.NO_COLOR ?? '') !== '') return false;
  const forced = io.env.FORCE_COLOR ?? '';
  return io.isTTY || (forced !== '' && forced !== '0' && forced !== 'false');
}

async function report(result: ScanResult, args: ParsedArgs, io: CliIo): Promise<number> {
  const machine = args.options.has('--json') || args.options.has('--sarif');
  if (args.options.has('--json')) io.stdout(renderJson([result]));
  else if (args.options.has('--sarif')) io.stdout(renderSarif([result]));
  else io.stdout(renderTerminal(result, { color: useColor(args, io), minSeverity: args.options.has('--all') ? 'info' : 'warn' }));

  const htmlFile = args.options.get('--html');
  if (htmlFile !== undefined) {
    try {
      await writeFile(htmlFile, renderHtml(result));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new UndertextError('input', `cannot write ${htmlFile}: ${reason}`, 'check that the directory exists and is writable');
    }
    (machine ? io.stderr : io.stdout)(`Wrote ${htmlFile}\n`);
  } else if (!machine && io.isTTY) {
    io.stdout('Two-pane report: add --html report.html\n');
  }

  const failOn = args.options.get('--fail-on');
  const met = failOn === 'high' ? result.summary.high > 0 : failOn === 'warn' && result.summary.high + result.summary.warn > 0;
  return met ? 1 : 0;
}

/** The --timeout value in milliseconds, or undefined for the library default. */
function timeoutMs(args: ParsedArgs): number | undefined {
  const value = args.options.get('--timeout');
  if (value === undefined) return undefined;
  const seconds = /^\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
  if (!(seconds > 0 && seconds <= MAX_TIMEOUT_SECONDS)) {
    throw usage(`--timeout must be a number of seconds between 0 and ${MAX_TIMEOUT_SECONDS} (got "${value}")`);
  }
  return Math.ceil(seconds * 1000);
}

async function readTarget(args: ParsedArgs, io: CliIo) {
  const target = singleTarget(args);
  const budget = timeoutMs(args);
  // The typed target may be local; what the page it returns links to may not be, unless the user says so.
  const fetcher = createFetcher({ allowPrivateNetwork: args.options.has('--allow-private-network'), target });
  const input = await resolveInput(target, {
    format: args.options.get('--format') as InputFormat | undefined,
    fetcher,
    stdin: io.stdin,
  });
  // Only a URL target may cause further network access, and only when its stylesheets are wanted.
  const fetchCss = input.baseUrl !== null && !args.options.has('--no-fetch-css');
  return { input, baseUrl: input.baseUrl ?? undefined, fetcher: fetchCss ? fetcher : undefined, timeoutMs: budget };
}

async function runScan(args: ParsedArgs, io: CliIo): Promise<number> {
  const { input, baseUrl, fetcher, timeoutMs: budget } = await readTarget(args, io);
  const result = await scan(input.content, {
    format: input.format,
    profile: args.options.get('--profile') as Profile | undefined,
    source: input.source,
    baseUrl,
    fetcher,
    timeoutMs: budget,
    notes: input.notes,
  });
  return report(result, args, io);
}

async function runClean(args: ParsedArgs, io: CliIo): Promise<number> {
  const { input, baseUrl, fetcher, timeoutMs: budget } = await readTarget(args, io);
  const { text, notes } = await cleanWithNotes(input.content, {
    format: input.format,
    source: input.source,
    baseUrl,
    fetcher,
    timeoutMs: budget,
    notes: input.notes,
  });
  io.stdout(text);
  // stdout carries only the cleaned text; what could not be checked goes to stderr so a pipeline still sees it.
  for (const note of notes) io.stderr(`note: ${scrub(note)}\n`);
  return 0;
}

async function runDemo(args: ParsedArgs, io: CliIo): Promise<number> {
  const demos = listDemos();
  const names = demos.map((demo) => demo.name).join(', ');
  if (args.options.has('--list')) {
    const width = Math.max(...demos.map((demo) => demo.name.length));
    for (const demo of demos) io.stdout(`${demo.name.padEnd(width)}  ${demo.title}\n`);
    return 0;
  }
  if (args.operands.length > 1) throw usage(`demo takes one name, got ${args.operands.length}`, `available demos: ${names}`);
  const name = args.operands[0] ?? demos[0]?.name;
  const demo = demos.find((candidate) => candidate.name === name);
  if (demo === undefined) throw usage(`unknown demo "${name}"`, `available demos: ${names}`);

  // The fetcher is required by the resolver's signature but never called: the target is a local file.
  const input = await resolveInput(demo.file, { fetcher: createFetcher(), stdin: io.stdin });
  const result = await scan(input.content, {
    format: input.format,
    profile: args.options.get('--profile') as Profile | undefined,
    source: `fixtures/demo/${basename(demo.file)}`,
  });
  const machine = args.options.has('--json') || args.options.has('--sarif');
  (machine ? io.stderr : io.stdout)(`demo "${demo.name}": ${demo.note}\nfixture: ${demo.file}\n\n`);
  return report(result, args, io);
}

/** Runs the CLI and resolves to the process exit code. Never calls process.exit and never throws. */
export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  try {
    if (argv.length === 0) {
      io.stderr(USAGE);
      return 2;
    }
    if (argv.includes('--help') || argv.includes('-h')) {
      io.stdout(USAGE);
      return 0;
    }
    if (argv.includes('--version') || argv.includes('-V')) {
      io.stdout(`${VERSION}\n`);
      return 0;
    }
    const args = parseArgs(argv);
    if (args.command === 'clean') return await runClean(args, io);
    if (args.command === 'demo') return await runDemo(args, io);
    return await runScan(args, io);
  } catch (error) {
    if (error instanceof UndertextError) {
      io.stderr(`undertext: ${scrub(error.message)}\n`);
      if (error.hint !== null) io.stderr(`  hint: ${scrub(error.hint)}\n`);
      return error.code === 'usage' ? 2 : 3;
    }
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`undertext: internal error: ${scrub(message)}\n  please report it at ${ISSUES_URL}\n`);
    return 70;
  }
}
