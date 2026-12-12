#!/usr/bin/env node

// src/cli.ts
async function main(argv, io) {
  void argv;
  void io;
  throw new Error("not implemented");
}

// src/bin.ts
process.exitCode = await main(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
  env: process.env,
  isTTY: process.stdout.isTTY === true
});
