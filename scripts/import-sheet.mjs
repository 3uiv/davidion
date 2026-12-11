// Adds questions, answers and rarities from a spreadsheet to the game's archive (src/archive.mjs).
//   node scripts/import-sheet.mjs "C:\path\to\sheet.html"   reads the Google Sheets "Web page (.html)" export, remembers it, applies it
//   node scripts/import-sheet.mjs                           re-applies the sheets already remembered (data/sheet-answers.json)
// Self-contained: it only rewrites the `export const ARCHIVE = ...;` line of src/archive.mjs and leaves the header comments alone.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { parseSheetHtml, groupSheet, mergeOverlay, mergeSheet, MIN_ANSWERS } from './sheet-lib.mjs';

const archiveUrl = new URL('../src/archive.mjs', import.meta.url), overlayUrl = new URL('../data/sheet-answers.json', import.meta.url);
const sheetPath = process.argv.slice(2).find(a => !a.startsWith('--'));

let overlay = existsSync(overlayUrl) ? JSON.parse(readFileSync(overlayUrl, 'utf8')) : [];
if (sheetPath) {
  const { rows, skipped } = parseSheetHtml(readFileSync(sheetPath, 'utf8'));
  const groups = groupSheet(rows);
  console.log(`Read ${rows.length} answers across ${groups.length} questions (skipped ${skipped.blank} blank rows, ${skipped.unknownTier} with an unknown rarity/ERROR).`);
  overlay = mergeOverlay(overlay, groups);
  mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
  writeFileSync(overlayUrl, '[\n' + overlay.map(g => JSON.stringify(g)).join(',\n') + '\n]\n');
} else if (!overlay.length) {
  console.error('No spreadsheet to apply. Run:  node scripts/import-sheet.mjs "path\\to\\your-sheet.html"');
  process.exit(1);
}

const text = readFileSync(archiveUrl, 'utf8');
const { ARCHIVE } = await import(archiveUrl.href + '?t=' + Date.now());
const { archive, stats } = mergeSheet(ARCHIVE, overlay);
const at = text.indexOf('export const ARCHIVE =');
if (at < 0) throw new Error('src/archive.mjs does not contain "export const ARCHIVE =".');
let header = text.slice(0, at);
if (!header.includes('data/sheet-answers.json')) header += '// Plus questions and answers from data/sheet-answers.json (scripts/import-sheet.mjs).\n';
writeFileSync(archiveUrl, header + 'export const ARCHIVE = ' + JSON.stringify(archive) + ';\n');

const count = a => a.reduce((n, e) => n + Object.values(e.t).flat().length, 0);
console.log(`
Questions: ${stats.questionsExisting} already in the game got more answers, ${stats.questionsNew} new ones were added.
Answers:   ${stats.answersAdded} added, ${stats.rarityChanged} existing answers got the sheet's rarity, ${stats.alreadySame} were already there with the same rarity.
Total now: ${archive.length} questions, ${count(archive)} answers (was ${ARCHIVE.length} and ${count(ARCHIVE)}).`);
if (stats.skippedTiny.length) console.log(`Skipped ${stats.skippedTiny.length} new question(s) with fewer than ${MIN_ANSWERS} answers: ${stats.skippedTiny.join('; ')}`);
console.log('Next: npm test, then npm run deploy.');
