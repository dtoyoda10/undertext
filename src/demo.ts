import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UndertextError } from './types.js';

export interface Demo {
  name: string;
  title: string;
  /** Absolute path of the fixture file. */
  file: string;
  /** Provenance line printed before the result, e.g. that the fixture is a reconstruction and its public source. */
  note: string;
}

// Resolves to <package>/fixtures/demo/ from both src/demo.ts and the bundled dist/cli.js.
const DEMO_DIR = new URL('../fixtures/demo/', import.meta.url);

function isEntry(value: unknown): value is Demo {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return [entry.name, entry.title, entry.file, entry.note].every((field) => typeof field === 'string' && field !== '');
}

/** Demos listed in fixtures/demo/index.json, resolved relative to the installed package. */
export function listDemos(): Demo[] {
  const indexPath = fileURLToPath(new URL('index.json', DEMO_DIR));
  const broken = (reason: string) =>
    new UndertextError('input', `cannot load the demo registry ${indexPath}: ${reason}`, 'reinstall undertext; the package ships fixtures/demo');
  let entries: unknown;
  try {
    entries = JSON.parse(readFileSync(indexPath, 'utf8'));
  } catch (error) {
    throw broken(error instanceof Error ? error.message : String(error));
  }
  if (!Array.isArray(entries) || entries.length === 0 || !entries.every(isEntry)) {
    throw broken('expected a non-empty list of { name, title, file, note }');
  }
  return entries.map((entry) => ({ ...entry, file: fileURLToPath(new URL(entry.file, DEMO_DIR)) }));
}
