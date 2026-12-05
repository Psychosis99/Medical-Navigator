#!/usr/bin/env node
/**
 * Generates the web app's copies of data that the Android app owns, so the two
 * apps share one source of truth instead of drifting apart:
 *
 *   SeedData.java  ->  server/src/seed.json        (providers, tests, consultant...)
 *   i18n.js        ->  client/src/i18n/strings.json (en / hi / bn UI strings)
 *   img/logo.jpg   ->  client/public/logo.jpg
 *
 *   node scripts/sync-shared.mjs          write the generated files
 *   node scripts/sync-shared.mjs --check  exit 1 if any are stale (used by tests)
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(here, '..');
const ROOT = path.resolve(WEB, '..');
const ANDROID = path.join(ROOT, 'app/src/main');
const require = createRequire(import.meta.url);

function seedJson() {
  // The same parser the Android UI test uses, so both read SeedData.java alike.
  const { parse } = require(path.join(ROOT, 'tools/test/seed-parser.js'));
  const src = fs.readFileSync(
    path.join(ANDROID, 'java/com/mednav/navigator/SeedData.java'), 'utf8');
  const version = Number((src.match(/SEED_VERSION\s*=\s*(\d+)/) || [])[1] || 1);
  return JSON.stringify({ version, ...parse() }, null, 2) + '\n';
}

function stringsJson() {
  // i18n.js keeps its tables in a closure. Evaluate it in a sandbox with one
  // line added that hands the table out - nothing else about it changes.
  const file = path.join(ANDROID, 'assets/www/js/i18n.js');
  const src = fs.readFileSync(file, 'utf8');
  const marker = "  var current = 'en';";
  if (!src.includes(marker)) throw new Error('i18n.js layout changed; update sync-shared');
  const sandbox = {};
  vm.runInNewContext(src.replace(marker, marker + '\n  globalThis.__STRINGS = STRINGS;'),
    sandbox, { filename: file });
  return JSON.stringify(sandbox.__STRINGS, null, 2) + '\n';
}

const outputs = [
  { file: path.join(WEB, 'server/src/seed.json'), content: () => seedJson() },
  { file: path.join(WEB, 'client/src/i18n/strings.json'), content: () => stringsJson() },
  { file: path.join(WEB, 'client/public/logo.jpg'),
    content: () => fs.readFileSync(path.join(ANDROID, 'assets/www/img/logo.jpg')) }
];

const check = process.argv.includes('--check');
let stale = 0;
for (const o of outputs) {
  const next = o.content();
  const prev = fs.existsSync(o.file) ? fs.readFileSync(o.file) : null;
  const same = prev && Buffer.compare(Buffer.from(next), prev) === 0;
  const rel = path.relative(WEB, o.file);
  if (check) {
    if (!same) { stale++; console.error(`stale: ${rel}`); }
  } else if (!same) {
    fs.mkdirSync(path.dirname(o.file), { recursive: true });
    fs.writeFileSync(o.file, next);
    console.log(`wrote ${rel}`);
  } else {
    console.log(`up to date ${rel}`);
  }
}
if (check && stale) {
  console.error('Run `npm run sync` in web/ to regenerate from the Android sources.');
  process.exit(1);
}
if (check) console.log('shared data in sync with the Android sources');
