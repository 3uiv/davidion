// Pulls the open Krillion dataset (CC BY 4.0) and writes src/archive.mjs, which the game plays from.
//   node scripts/import-krillion-dataset.mjs                 downloads from every known copy and keeps the newest
//   node scripts/import-krillion-dataset.mjs some.json       uses a file you already downloaded
//   node scripts/import-krillion-dataset.mjs https://...     uses one specific web address
//   add --force to replace the archive even if the new data is older
// Run it again any time to pick up newer dives.
import { readFileSync, writeFileSync } from 'node:fs';
import { convert, toModule, SOURCES, newestDive, newestDate, chooseSource } from './krillion-dataset-lib.mjs';

const args = process.argv.slice(2), force = args.includes('--force'), target = args.find(a => !a.startsWith('--'));
const isUrl = s => /^https?:\/\//i.test(s);
const download = async url => {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Davidion dataset import' }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) return { error: `HTTP ${r.status}` };
    const dives = JSON.parse(await r.text());
    return Array.isArray(dives) ? { dives } : { error: 'not a list of dives' };
  } catch (e) { return { error: e.cause?.code || e.message }; }
};

let dives, source;
if (target && !isUrl(target)) { dives = JSON.parse(readFileSync(target, 'utf8')); source = target; }
else {
  const wanted = target ? [{ name: 'the address you gave', url: target }] : SOURCES;
  const results = [];
  for (const s of wanted) {
    const got = await download(s.url);
    console.log(got.dives ? `  ${s.name}: ${got.dives.length} dives, newest #${newestDive(got.dives)} (${newestDate(got.dives) || 'no date'})` : `  ${s.name}: could not download (${got.error})`);
    results.push({ ...s, dives: got.dives || null });
  }
  const best = chooseSource(results);
  if (!best) {
    console.error('Could not download the dataset from any source. Check your internet connection, or download krillion_dives.json from the GitHub page (the data folder) and run: node scripts/import-krillion-dataset.mjs krillion_dives.json');
    process.exit(1);
  }
  dives = best.dives; source = best.url; console.log(`Using: ${best.name}`);
}

const list = convert(dives);
if (list.length < 50) { console.error(`Only ${list.length} usable prompts found; not writing anything. Is this the right file?`); process.exit(1); }

// Never replace the archive with an older copy by accident.
let current = 0;
try { current = (await import('../src/archive.mjs')).ARCHIVE.reduce((m, e) => Math.max(m, e.d || 0), 0); } catch { /* no archive yet */ }
const incoming = newestDive(dives);
if (incoming < current && !force) {
  console.error(`The data you chose ends at dive #${incoming}, but your archive already goes to dive #${current}. Nothing was changed. Add --force if you really want to replace it.`);
  process.exit(1);
}

writeFileSync(new URL('../src/archive.mjs', import.meta.url), toModule(list, source));
const answers = list.reduce((n, e) => n + Object.values(e.t).flat().length, 0);
console.log(`Wrote src/archive.mjs: ${dives.length} dives, ${list.length} distinct prompts, ${answers} sample answers. Newest dive: #${incoming}${newestDate(dives) ? ` (${newestDate(dives)})` : ''}${incoming > current ? `, up from #${current}.` : incoming === current ? ', nothing newer than your current archive.' : '.'}`);
