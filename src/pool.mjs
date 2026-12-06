// Builds one dive: seven random prompts from the Krillion dataset (src/archive.mjs), each with its real wording and tiered answers.
// Until the dataset has been imported (fewer than 50 prompts) it falls back to the built-in bank so the game still works.
import { ARCHIVE } from './archive.mjs';
import { buildUnlimited } from './bank.mjs';

export function makeRandom(seed) {                      // deterministic: the same run id always rebuilds the same dive
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const SOURCE = 'Krillion Daily Dive Dataset (KrillionHQ, CC BY 4.0)';

export function buildDive(seed, archive = ARCHIVE) {
  if (archive.length < 50) return buildUnlimited(seed);
  const rand = makeRandom(String(seed)), order = archive.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const picked = [], days = new Set();
  for (const i of order) { if (picked.length === 7) break; if (days.has(archive[i].d)) continue; days.add(archive[i].d); picked.push(archive[i]); }
  for (const i of order) { if (picked.length === 7) break; if (!picked.includes(archive[i])) picked.push(archive[i]); }   // only if there were fewer than 7 source days
  return { date: `u-${seed}`, dayNumber: 0, source: SOURCE, unlimited: true, prompts: picked.map((e, n) => ({
    id: `u${n + 1}`, text: e.q,
    answers: Object.entries(e.t).flatMap(([tier, list]) => list.map(answer => ({ answer, tier }))),
  })) };
}
export const poolStats = (archive = ARCHIVE) => ({ prompts: archive.length, answers: archive.reduce((n, e) => n + Object.values(e.t).flat().length, 0) });
