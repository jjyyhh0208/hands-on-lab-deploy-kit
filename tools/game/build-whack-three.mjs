/*
 * Bundles the part of three.js the whack-a-mole quiz uses (tools/game/whack-three-entry.mjs) into labs/ch-copilot-quiz-whack/game/three-lib.js,
 * a classic script that defines the global THREE — local, minified, no CDN. three.js r187 is MIT licensed (the licence text is copied next to it).
 *
 * three and esbuild are NOT dependencies of this repository; install them once in any empty folder and point this script at it:
 *   mkdir %TEMP%\three-fetch && cd %TEMP%\three-fetch && npm init -y && npm install three@0.187.0 esbuild
 *   node tools/game/build-whack-three.mjs %TEMP%\three-fetch
 * The repository allows 1,000,000 bytes per tracked file: the script stops when the bundle is bigger (add only the names whack-scene.js really uses).
 */
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const folder = resolve(process.argv[2] ?? '');
if (!process.argv[2]) {
  console.error('usage: node tools/game/build-whack-three.mjs <folder with node_modules/three and node_modules/esbuild>');
  process.exit(2);
}
const need = createRequire(join(folder, 'package.json'));
const { build } = need('esbuild');
const version = JSON.parse(readFileSync(join(folder, 'node_modules', 'three', 'package.json'), 'utf8')).version;
const outDir = join(ROOT, 'labs', 'ch-copilot-quiz-whack', 'game');
const outfile = join(outDir, 'three-lib.js');
mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [join(ROOT, 'tools', 'game', 'whack-three-entry.mjs')],
  bundle: true,
  minify: true,
  format: 'iife',
  globalName: 'THREE',
  legalComments: 'none',
  target: 'es2020',
  alias: { three: join(folder, 'node_modules', 'three', 'build', 'three.module.js') },
  banner: { js: `/* three.js r${version.split('.')[1]} (MIT) — subset for the whack quiz, bundled by tools/game/build-whack-three.mjs. Licence: THREE-LICENSE.txt */` },
  outfile,
});
copyFileSync(join(folder, 'node_modules', 'three', 'LICENSE'), join(outDir, 'THREE-LICENSE.txt'));
const bytes = statSync(outfile).size;
console.log(`✔ ${outfile} (${(bytes / 1024).toFixed(0)} KB, three ${version})`);
if (bytes >= 1_000_000) {
  console.error('✖ the bundle is 1,000,000 bytes or more: the repository does not allow that');
  process.exit(1);
}
