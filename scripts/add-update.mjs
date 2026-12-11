// Adds an entry to the top of the update log (src/changelog.mjs).
//   node scripts/add-update.mjs "Title" "What changed" "Another thing that changed"
import { readFileSync, writeFileSync } from 'node:fs';
const [title, ...changes] = process.argv.slice(2);
if (!title || !changes.length) { console.error('Usage: node scripts/add-update.mjs "Title" "What changed" ["Another change" ...]'); process.exit(1); }
const file = new URL('../src/changelog.mjs', import.meta.url), text = readFileSync(file, 'utf8');
const date = new Date().toLocaleDateString('en-CA'), mark = 'export const CHANGELOG = [\n';
if (!text.includes(mark)) { console.error('src/changelog.mjs has an unexpected format.'); process.exit(1); }
writeFileSync(file, text.replace(mark, `${mark}  ${JSON.stringify({ date, title, changes })},\n`));
console.log(`Added to the update log: ${title}`);
