import { main } from './cli.js';

// A reader that stops early (`undertext page.html --json | head`) closes the pipe. That is its choice, not a crash.
// Any other write failure (a full disk, say) must not look like a finding: exit 1 means the --fail-on threshold was met.
let outputFailed = false;
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE' || outputFailed) return;
  outputFailed = true;
  process.exitCode = 3;
  process.stderr.write(`undertext: cannot write output: ${error.message}\n`);
});

const exitCode = await main(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
  env: process.env,
  isTTY: process.stdout.isTTY === true,
});
if (!outputFailed) process.exitCode = exitCode;
