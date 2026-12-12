// Bundles the CLI and library into dist/ (committed, so `npx github:dtoyoda10/undertext` needs no build step).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  // Licence notices ship once, complete, in THIRD_PARTY_LICENSES.txt rather than as scattered comments.
  legalComments: 'none',
  metafile: true,
  // css-tree's Node entry loads JSON through createRequire, which cannot be bundled; its prebuilt ESM file can.
  alias: { 'css-tree': 'css-tree/dist/csstree.esm' },
  logLevel: 'warning',
};

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

const cli = await build({
  ...shared,
  entryPoints: ['src/bin.ts'],
  outfile: join(outdir, 'cli.js'),
  banner: { js: '#!/usr/bin/env node' },
});
const library = await build({ ...shared, entryPoints: ['src/index.ts'], outfile: join(outdir, 'index.js') });

// The bundles are the distribution, so the notice every bundled package's licence requires travels with them.
const bundledDirs = new Set();
for (const input of [...Object.keys(cli.metafile.inputs), ...Object.keys(library.metafile.inputs)]) {
  const match = /^(.*\/)?node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match) bundledDirs.add(join(root, match[1] ?? '', 'node_modules', match[2]));
}
// css-tree is bundled from its prebuilt file, which already contains these two; the metafile cannot see them.
for (const embedded of ['mdn-data', 'source-map-js']) bundledDirs.add(join(root, 'node_modules', embedded));
const notices = [...bundledDirs]
  .map((dir) => {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const licenceFile = readdirSync(dir).find((name) => /^(licen[cs]e|copying)(\.|$)/i.test(name));
    if (licenceFile === undefined) throw new Error(`bundled package ${manifest.name} ships no licence file`);
    const text = readFileSync(join(dir, licenceFile), 'utf8').replace(/\r\n/g, '\n').trim();
    return { id: `${manifest.name}@${manifest.version}`, licence: manifest.license, text };
  })
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
const header =
  'undertext bundles the following third-party packages in dist/cli.js and dist/index.js.\n' +
  'Each is reproduced here with the licence text it is distributed under.\n';
writeFileSync(
  join(outdir, 'THIRD_PARTY_LICENSES.txt'),
  header + notices.map(({ id, licence, text }) => `\n${'-'.repeat(78)}\n${id} (${licence})\n${'-'.repeat(78)}\n\n${text}\n`).join(''),
);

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
