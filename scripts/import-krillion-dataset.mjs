// Pulls the open Krillion dataset (CC BY 4.0) and writes src/archive.mjs, which the game plays from.
//   node scripts/import-krillion-dataset.mjs              downloads the latest from GitHub
//   node scripts/import-krillion-dataset.mjs some.json    uses a file you already downloaded
// Run it again any time to pick up newer dives.
import { readFileSync, writeFileSync } from 'node:fs';
import { convert, toModule } from './krillion-dataset-lib.mjs';
const URL_ = 'https://raw.githubusercontent.com/StruggleYang/krillion-dataset/main/data/krillion_dives.json';
const file = process.argv[2];
let raw;
if (file) raw = readFileSync(file, 'utf8');
else {
  try { const r = await fetch(URL_, { headers: { 'User-Agent': 'Davidion dataset import' } }); if (!r.ok) { console.error(`Download failed: HTTP ${r.status}`); process.exit(1); } raw = await r.text(); }
  catch (e) { console.error(`Could not download the dataset (${e.cause?.code || e.message}). Check your internet connection, or download krillion_dives.json from the GitHub page and run: node scripts/import-krillion-dataset.mjs krillion_dives.json`); process.exit(1); }
}
const dives = JSON.parse(raw), list = convert(dives);
if (list.length < 50) { console.error(`Only ${list.length} usable prompts found; not writing anything. Is this the right file?`); process.exit(1); }
writeFileSync(new URL('../src/archive.mjs', import.meta.url), toModule(list));
const answers = list.reduce((n, e) => n + Object.values(e.t).flat().length, 0);
console.log(`Wrote src/archive.mjs: ${dives.length} dives, ${list.length} distinct prompts, ${answers} sample answers.`);
