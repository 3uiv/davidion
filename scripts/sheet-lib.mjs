// Reads a spreadsheet export (Google Sheets "Web page (.html)") of Krillion questions, answers and rarities,
// and merges it into the game's archive. No libraries needed.
// Rules: a question that already exists gets every listed answer as an answer choice; an answer that already exists
// (compared the way the game compares typed answers) keeps its place but takes the spreadsheet's rarity; nothing is ever added twice.
import { normalize } from '../public/rules.mjs';

export const TIER_KEYS = { 'plankton': 'plankton', 'too clever': 'tooclever', 'schooler': 'schooler', 'uncharted': 'uncharted', 'rare': 'rare', 'deep cut': 'deepcut', 'deepcut': 'deepcut', 'one in a krillion': 'krillion' };
export const MIN_ANSWERS = 6;   // a brand-new question needs at least this many answers to be playable
const TIER_ORDER = ['plankton', 'tooclever', 'schooler', 'uncharted', 'rare', 'deepcut', 'krillion'];

export const questionKey = q => String(q || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').replace(/[\s.?!]+$/, '').trim();
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e.toLowerCase()] ?? m));

export function parseSheetHtml(html) {
  const rows = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    rows.push([...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => decode(c[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trim()));
  }
  const head = rows.findIndex(r => r.includes('answer') && r.includes('question') && r.includes('tier'));
  if (head < 0) throw new Error('Could not find the header row (it needs columns named answer, question and tier).');
  const col = name => rows[head].indexOf(name), A = col('answer'), Q = col('question'), T = col('tier'), D = col('dive');
  const out = [], skipped = { blank: 0, unknownTier: 0 };
  for (const r of rows.slice(head + 1)) {
    const a = (r[A] || '').trim(), q = (r[Q] || '').trim(), tier = TIER_KEYS[(r[T] || '').trim().toLowerCase()];
    if (!a || !q) { skipped.blank++; continue; }
    if (!tier) { skipped.unknownTier++; continue; }   // e.g. rows whose tier says ERROR
    out.push({ q, a, tier, dive: D >= 0 ? Number(String(r[D]).replace(/[^\d]/g, '')) || 0 : 0 });
  }
  return { rows: out, skipped };
}

// One entry per question. If the same answer appears twice for a question, the newest dive wins (a later row wins a tie).
export function groupSheet(rows) {
  const byQ = new Map();
  for (const { q, a, tier, dive } of rows) {
    const k = questionKey(q);
    let g = byQ.get(k); if (!g) byQ.set(k, g = { q, d: 0, answers: new Map() });
    g.d = Math.max(g.d, dive);
    const n = normalize(a), old = g.answers.get(n);
    if (!old || dive >= old.dive) g.answers.set(n, { a: old?.a ?? a, tier, dive });
  }
  return [...byQ.values()].map(g => {
    const t = {}; for (const { a, tier } of g.answers.values()) (t[tier] ||= []).push(a);
    return { q: g.q, d: g.d, t: Object.fromEntries(TIER_ORDER.filter(k => t[k]).map(k => [k, t[k]])) };
  });
}

// Adds new groups on top of an overlay saved earlier; where both name the same answer, the newer spreadsheet wins.
export function mergeOverlay(overlay, groups) { return mergeSheet(overlay, groups, { minAnswers: 1 }).archive; }

export function mergeSheet(archive, groups, { minAnswers = MIN_ANSWERS } = {}) {
  const out = archive.map(e => ({ ...e, t: Object.fromEntries(Object.entries(e.t).map(([k, l]) => [k, [...l]])) }));
  const index = new Map(out.map((e, i) => [questionKey(e.q), i]));
  const stats = { questionsNew: 0, questionsExisting: 0, answersAdded: 0, rarityChanged: 0, alreadySame: 0, skippedTiny: [] };
  for (const g of groups) {
    const k = questionKey(g.q), at = index.get(k);
    if (at === undefined) {
      const total = Object.values(g.t).flat().length;
      if (total < minAnswers) { stats.skippedTiny.push(`${g.q} (${total})`); continue; }
      index.set(k, out.length); out.push({ q: g.q, d: g.d, t: Object.fromEntries(Object.entries(g.t).map(([t, l]) => [t, [...l]])) });
      stats.questionsNew++; stats.answersAdded += total; continue;
    }
    const e = out[at]; stats.questionsExisting++; e.d = Math.max(e.d || 0, g.d || 0);
    const where = new Map();
    for (const [tier, list] of Object.entries(e.t)) list.forEach(a => where.set(normalize(a), { tier, a }));
    for (const [tier, list] of Object.entries(g.t)) for (const a of list) {
      const n = normalize(a), have = where.get(n);
      if (!have) { (e.t[tier] ||= []).push(a); where.set(n, { tier, a }); stats.answersAdded++; }
      else if (have.tier !== tier) {   // same answer, different rarity: the spreadsheet wins
        e.t[have.tier] = e.t[have.tier].filter(x => normalize(x) !== n);
        (e.t[tier] ||= []).push(have.a); where.set(n, { tier, a: have.a }); stats.rarityChanged++;
      } else stats.alreadySame++;
    }
    for (const t of Object.keys(e.t)) if (!e.t[t].length) delete e.t[t];
  }
  return { archive: out, stats };
}
