// Bundles the CLI and library into dist/ (committed, so `npx github:dtoyoda10/undertext` needs no build step).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outdir = resolve(process.argv[2] ?? join(root, 'dist'));

const shared = {
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  legalComments: 'none',
  // css-tree's Node entry loads JSON through createRequire, which cannot be bundled; its prebuilt ESM file can.
  alias: { 'css-tree': 'css-tree/dist/csstree.esm' },
  logLevel: 'warning',
};

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

await build({
  ...shared,
  entryPoints: ['src/bin.ts'],
  outfile: join(outdir, 'cli.js'),
  banner: { js: '#!/usr/bin/env node' },
});
await build({ ...shared, entryPoints: ['src/index.ts'], outfile: join(outdir, 'index.js') });

const dtsTmp = join(root, '.dts-tmp');
rmSync(dtsTmp, { recursive: true, force: true });
execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.json'], {
  cwd: root,
  stdio: 'inherit',
});
// Only the public surface ships: index re-exports types and api, and neither references a bundled dependency.
for (const name of ['index.d.ts', 'types.d.ts', 'api.d.ts', 'version.d.ts']) {
  copyFileSync(join(dtsTmp, name), join(outdir, name));
}
rmSync(dtsTmp, { recursive: true, force: true });
