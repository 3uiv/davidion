import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { convert, toModule, chooseSource, newestDive, newestDate, SOURCES } from '../scripts/krillion-dataset-lib.mjs';
import { buildDive, poolStats } from '../src/pool.mjs';
import { matchAnswer, TIERS } from '../public/rules.mjs';

const names = ['Plankton', 'Too Clever', 'Schooler', 'Rare', 'Deep cut', 'One in a Krillion'];
const sample = Array.from({ length: 80 }, (_, i) => ({ n: 80 - i, date: '2026-09-' + String(i % 28 + 1).padStart(2, '0'), prompts: Array.from({ length: 7 }, (_, p) => ({
  q: `Name thing ${i}-${p}`, accepted: 200,
  tiers: names.map((name, t) => ({ name, count: 3, picks: [`Pick ${i}-${p}-${t}a`, `Pick ${i}-${p}-${t}b`] })).reverse(),   // rarest first, like the real file
})) }));

test('dataset conversion keeps real wording and maps every tier name', () => {
  const list = convert(sample);
  assert.equal(list.length, 560);
  const first = list[0];
  assert.equal(first.q, 'Name thing 0-0'); assert.equal(first.d, 80);
  assert.deepEqual(Object.keys(first.t).sort(), ['deepcut', 'krillion', 'plankton', 'rare', 'schooler', 'tooclever']);
  for (const k of Object.keys(first.t)) assert.ok(TIERS[k], k);
});

test('repeated prompts merge, tiny or malformed ones are dropped', () => {
  const dup = [{ n: 2, prompts: [{ q: 'Name a fruit', tiers: [{ name: 'Rare', picks: ['Kiwi', 'Fig', 'Lime', 'Plum', 'Pear', 'Date'] }] }] },
               { n: 1, prompts: [{ q: 'name a  fruit', tiers: [{ name: 'Plankton', picks: ['Apple', 'kiwi'] }] }, { q: 'Too small', tiers: [{ name: 'Rare', picks: ['x'] }] }, { q: '', tiers: [] }] }];
  const list = convert(dup);
  assert.equal(list.length, 1); assert.equal(list[0].d, 2);
  assert.deepEqual(list[0].t.plankton, ['Apple']);          // 'kiwi' already counted under its newer tier
  assert.throws(() => convert({}), /list of dives/);
});

test('a dive is seven distinct prompts from seven different days, rebuilt identically from its id', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ark-')), file = join(dir, 'archive.mjs');
  writeFileSync(file, toModule(convert(sample)));
  const { ARCHIVE } = await import(pathToFileURL(file).href);
  assert.equal(poolStats(ARCHIVE).prompts, 560);
  const a = buildDive('run-1', ARCHIVE), b = buildDive('run-1', ARCHIVE), c = buildDive('run-2', ARCHIVE);
  assert.deepEqual(a, b); assert.notDeepEqual(a.prompts.map(p => p.text), c.prompts.map(p => p.text));
  assert.equal(a.prompts.length, 7); assert.equal(new Set(a.prompts.map(p => p.text)).size, 7);
  assert.equal(a.unlimited, true); assert.match(a.source, /CC BY 4\.0/);
  const days = a.prompts.map(p => Number(p.text.match(/thing (\d+)-/)[1]));
  assert.equal(new Set(days).size, 7);
  for (const p of a.prompts) {
    assert.equal(p.answers.length, 12);
    const rare = p.answers.find(x => x.tier === 'krillion');
    assert.equal(matchAnswer(rare.answer, p.answers).tier, 'krillion');
  }
});

test('with no dataset imported yet the game still plays from the built-in bank', () => {
  const d = buildDive('fallback-seed', []);
  assert.equal(d.prompts.length, 7); assert.equal(d.source, 'Davidion unlimited bank');
});

test('importer picks the copy with the newest dive and ignores failed downloads', () => {
  const mk = (...ns) => ns.map((n, i) => ({ n, date: '2026-12-0' + (i + 1), prompts: [] }));
  const results = [{ name: 'fork', dives: mk(145, 144) }, { name: 'broken', dives: null }, { name: 'original', dives: mk(138, 137) }, { name: 'tie', dives: mk(145) }];
  assert.equal(chooseSource(results).name, 'fork');
  assert.equal(chooseSource([{ name: 'a', dives: null }]), null);
  assert.equal(newestDive(mk(3, 9, 5)), 9); assert.equal(newestDate([{ n: 4, date: '2026-12-01' }]), '2026-12-01'); assert.equal(newestDive('nope'), 0);
  assert.ok(SOURCES[0].url.includes('imdehydrated') && SOURCES.at(-1).url.includes('StruggleYang'));
});
test('generated archive records where it was retrieved from', () => {
  assert.match(toModule([], 'https://example.test/x.json'), /Retrieved from: https:\/\/example\.test\/x\.json/);
  assert.doesNotMatch(toModule([]), /Retrieved from/);
});
