import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.mjs';
import { DATASETS, buildUnlimited, bankStats } from '../src/bank.mjs';
import { buildDive } from '../src/pool.mjs';
import { TIERS, matchAnswer } from '../public/rules.mjs';

function database(files = ['0001_initial.sql', '0002_pause.sql', '0003_score_range.sql']) {
  const db = new DatabaseSync(':memory:');
  for (const f of files) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prepare = sql => ({ bind(...args) { const s = db.prepare(sql); return { async first() { return s.get(...args) || null; }, async all() { return { results: s.all(...args) }; }, async run() { const r = s.run(...args); return { success: true, meta: { changes: Number(r.changes) } }; } }; }, async first() { return db.prepare(sql).get() || null; } });
  return { prepare, async batch(list) { db.exec('BEGIN'); try { const r = []; for (const s of list) r.push(await s.run()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }, close: () => db.close() };
}
function service(files) {
  const env = { DB: database(files), BUCKET: null, LOCAL_DEVELOPMENT: 'true', REFERENCE_SYNC: 'false', ASSETS: { fetch: async () => new Response('nf', { status: 404 }) } };
  let cookie = '';
  return { env, async call(path, data) {
    const r = await worker.fetch(new Request('http://localhost:3051' + path, data === undefined ? { headers: { Cookie: cookie } } : { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', Cookie: cookie } }), env, { waitUntil() {} });
    const set = r.headers.get('Set-Cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, body: await r.json() };
  } };
}

test('bank is wide, ordered lists produce all six rarity ladders sensibly', () => {
  const stats = bankStats();
  assert.ok(stats.lists >= 50 && stats.answers >= 4000, JSON.stringify(stats));
  for (const ds of DATASETS) assert.ok(ds.entries.length >= 8, ds.id + ' is too small');
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const puzzle = buildUnlimited('seed-' + i);
    assert.equal(puzzle.prompts.length, 7);
    assert.equal(new Set(puzzle.prompts.map(p => p.text)).size, 7);
    for (const p of puzzle.prompts) {
      assert.ok(p.answers.length >= 8);
      assert.equal(p.answers[0].tier, 'plankton');
      assert.equal(p.answers.at(-1).tier, 'krillion');
      for (const a of p.answers) assert.ok(TIERS[a.tier], a.tier);
      seen.add(p.text);
    }
  }
  assert.ok(seen.size > 300, 'variety: ' + seen.size);
  assert.deepEqual(buildUnlimited('same'), buildUnlimited('same'));
  assert.notDeepEqual(buildUnlimited('same').prompts.map(p => p.text), buildUnlimited('other').prompts.map(p => p.text));
});

test('filtered questions only accept answers that satisfy the filter', () => {
  const puzzle = buildUnlimited('filters');
  for (const p of puzzle.prompts) {
    const m = p.text.match(/starts with the letter ([A-Z])/);
    if (m) for (const a of p.answers) assert.equal(a.answer.replace(/^the\s+/i, '')[0].toUpperCase(), m[1]);
  }
  const plain = buildUnlimited('a').prompts[0];
  assert.equal(matchAnswer(plain.answers[0].answer, plain.answers).tier, 'plankton');
});

test('an unlimited dive runs through the server, is separate from the daily and never repeats', async () => {
  const s = service();
  const a = await s.call('/api/start', { practice: true });
  const b = await s.call('/api/start', { practice: true });
  assert.equal(a.body.mode, 'practice'); assert.equal(a.body.unlimited, true); assert.equal(a.body.resetsAt, null);
  assert.notEqual(a.body.runId, b.body.runId);
  assert.notDeepEqual(a.body.prompts.map(p => p.text), b.body.prompts.map(p => p.text));
  assert.equal(a.body.prompts.length, 7);
  assert.ok(!JSON.stringify(a.body).includes('"answers"'), 'answers must stay on the server');

  // play all seven rounds using the same deterministic bank the server uses
  const puzzle = buildDive(a.body.runId);
  let total = 0, expectedTotal = 0, state = a.body;
  for (let round = 0; round < 7; round++) {
    const target = puzzle.prompts[round].answers.at(-1);         // any listed answer
    const expected = matchAnswer(target.answer, puzzle.prompts[round].answers);
    assert.equal(state.prompts[round].text, puzzle.prompts[round].text);
    const r = await s.call('/api/answer', { runId: a.body.runId, round, answer: target.answer, confirm: true });
    assert.equal(r.status, 200); assert.equal(r.body.result.tier, expected.tier); total += r.body.result.score; expectedTotal += TIERS[expected.tier].score;
    state = r.body.state;
    if (round < 6) await s.call('/api/next', { runId: a.body.runId });
  }
  assert.equal(total, expectedTotal); assert.equal(state.completed, true);
  const review = await s.call('/api/review?run=' + a.body.runId);
  assert.equal(review.status, 200); assert.equal(review.body.betterThan, null); assert.equal(review.body.prompts.length, 7);

  // the daily dive is untouched and still available
  const daily = await s.call('/api/start', {});
  assert.equal(daily.body.mode, 'daily'); assert.equal(daily.body.unlimited, false); assert.ok(daily.body.resetsAt > Date.now());
  assert.equal(daily.body.results.length, 0);
  const rows = await s.env.DB.prepare("SELECT COUNT(*) AS n FROM runs WHERE mode='daily'").bind().all();
  assert.equal(rows.results[0].n, 1);
  s.env.DB.close();
});

test('unlimited sometimes replays saved past daily puzzles, never today\'s, never samples', async () => {
  const s = service();
  const { etDate } = await import('../public/rules.mjs');
  const today = etDate();
  const prompts = Array.from({ length: 7 }, (_, i) => ({ id: 'p' + i, text: 'Saved question ' + i, answers: ['a', 'b', 'c', 'd', 'e'].map((w, n) => ({ answer: 'Word ' + w + i, tier: ['plankton', 'schooler', 'rare', 'deepcut', 'krillion'][n] })) }));
  const save = (date, source) => s.env.DB.prepare('INSERT INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').bind(date, 1, source, JSON.stringify({ date, dayNumber: 1, prompts })).run();
  await save('2026-01-02', 'Reference snapshot from krillion.io');
  await save(today, 'Reference snapshot from krillion.io');           // today's must stay out
  await save('2026-01-03', 'Davidion sample bank');                    // samples must stay out
  s.env.REPLAY_CHANCE = '1';
  const realRandom = Math.random; Math.random = () => 0;               // force the replay branch
  try {
    const a = await s.call('/api/start', { practice: true });
    assert.equal(a.body.unlimited, true); assert.equal(a.body.resetsAt, null);
    assert.match(a.body.date, /^ur-2026-01-02-/);
    assert.equal(a.body.prompts[0].text, 'Saved question 0');
    assert.ok(!JSON.stringify(a.body).includes('Word a0'), 'answers must stay on the server');
    let state = a.body;
    for (let round = 0; round < 7; round++) {
      const r = await s.call('/api/answer', { runId: a.body.runId, round, answer: 'Word e' + round, confirm: true });
      assert.equal(r.body.result.tier, 'krillion'); state = r.body.state;
      if (round < 6) await s.call('/api/next', { runId: a.body.runId });
    }
    assert.equal(state.completed, true); assert.equal(state.score, 700);
    const review = await s.call('/api/review?run=' + a.body.runId);
    assert.equal(review.status, 200); assert.equal(review.body.prompts.length, 7); assert.equal(review.body.betterThan, null);
    // with nothing but today's puzzle and samples saved, it falls back to the bank
    await s.env.DB.prepare("DELETE FROM puzzles WHERE date='2026-01-02'").bind().run();
    const b = await s.call('/api/start', { practice: true });
    assert.match(b.body.date, /^u-/);
  } finally { Math.random = realRandom; }
  s.env.DB.close();
});

test('backfill saves past puzzles from the reference service, is token-protected and skips what it has', async () => {
  const s = service(); s.env.ADMIN_TOKEN = 'secret'; s.env.BACKFILL_DELAY_MS = '0';
  const reveal = date => ({ date, prompts: Array.from({ length: 7 }, (_, i) => ({ id: 'p' + i, text: 'Q' + i, answers: [{ answer: 'Top', tier: 'plankton' }, { answer: 'Deep', tier: 'deepcut' }, { answer: 'Odd', tier: 'krillion' }] })) });
  const realFetch = globalThis.fetch, urls = [];
  globalThis.fetch = async url => { urls.push(String(url)); const d = String(url).split('date=')[1]; return d === '2026-07-18' ? new Response('no', { status: 404 }) : Response.json(reveal(d)); };
  try {
    const post = (body, token = 'secret') => worker.fetch(new Request('http://localhost:3051/api/admin/backfill', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token } }), s.env, { waitUntil() {} }).then(async r => ({ status: r.status, body: await r.json() }));
    assert.equal((await post({ from: '2026-07-16', to: '2026-07-20' }, 'wrong')).status, 404);
    assert.equal((await post({ from: '2026-07-01', to: '2026-09-30' })).status, 400);            // more than 15 days
    const a = await post({ from: '2026-07-16', to: '2026-07-20' });
    assert.deepEqual(a.body.saved, ['2026-07-16', '2026-07-17', '2026-07-19', '2026-07-20']);
    assert.equal(a.body.failed.length, 1); assert.equal(a.body.failed[0].date, '2026-07-18');
    const row = await s.env.DB.prepare('SELECT day_number,source FROM puzzles WHERE date=?').bind('2026-07-20').first();
    assert.equal(row.day_number, 5); assert.equal(row.source, 'Reference snapshot from krillion.io');
    const b = await post({ from: '2026-07-16', to: '2026-07-20' });
    assert.deepEqual(b.body.skipped, ['2026-07-16', '2026-07-17', '2026-07-19', '2026-07-20']);
    assert.equal(urls.length, 6);                                                                // 5 days + 1 retry of the failed day, nothing refetched
    // saved days are now replayable by Unlimited
    s.env.REPLAY_CHANCE = '1';
    const realRandom = Math.random; Math.random = () => 0;
    try { const u = await s.call('/api/start', { practice: true }); assert.match(u.body.date, /^ur-2026-07-\d\d-/); } finally { Math.random = realRandom; }
    // a sample for a past day gets replaced by the real puzzle
    await s.env.DB.prepare("INSERT INTO puzzles(date,day_number,source,content) VALUES('2026-07-21',6,'Davidion sample bank','{}')").bind().run();
    assert.deepEqual((await post({ from: '2026-07-21', to: '2026-07-21' })).body.saved, ['2026-07-21']);
  } finally { globalThis.fetch = realFetch; }
  s.env.DB.close();
});

test('PASS skips a prompt for zero points, cannot be replayed, and a dive of seven passes completes', async () => {
  const s = service();
  const a = await s.call('/api/start', { practice: true });
  let state = a.body;
  for (let round = 0; round < 7; round++) {
    const r = await s.call('/api/answer', { runId: a.body.runId, round, pass: true, answer: 'ignored' });
    assert.equal(r.status, 200);
    assert.equal(r.body.result.score, 0); assert.equal(r.body.result.tier, null); assert.equal(r.body.result.rawAnswer, null);
    const again = await s.call('/api/answer', { runId: a.body.runId, round, pass: true });
    assert.equal(again.body.alreadyScored, true);
    state = r.body.state;
    if (round < 6) { assert.equal(state.completed, false); state = (await s.call('/api/next', { runId: a.body.runId })).body; }
  }
  assert.equal(state.completed, true); assert.equal(state.score, 0); assert.equal(state.results.length, 7);
  s.env.DB.close();
});

test('NHS Edition starts a real server dive and builds 7 distinct prompts from any list', async () => {
  const { buildNhs, nhsReady } = await import('../src/nhs.mjs');
  const s = service();
  const r = await s.call('/api/start', { mode: 'nhs' });
  assert.equal(r.status, 200); assert.equal(r.body.prompts.length, 7); assert.ok(String(r.body.date).startsWith('n-'));
  const list = Array.from({ length: 10 }, (_, i) => ({ q: 'Name NHS thing ' + i, a: { plankton: ['A' + i], krillion: [{ answer: 'Z' + i, aliases: ['zz' + i] }] } }));
  assert.equal(nhsReady(list), true); assert.equal(nhsReady([]), false);
  const d = buildNhs('abc', list);
  assert.equal(d.prompts.length, 7); assert.equal(new Set(d.prompts.map(p => p.text)).size, 7);
  assert.equal(d.prompts[0].answers[1].tier, 'krillion'); assert.deepEqual(buildNhs('abc', list), d);
  s.env.DB.close();
});

test('NHS dive end to end: "did you mean" suggestions come from the server, then score on confirm; big and negative scores can be stored', async () => {
  const { buildNhs } = await import('../src/nhs.mjs');
  const s = service();
  const start = await s.call('/api/start', { mode: 'nhs' });
  const run = start.body.runId, puzzle = buildNhs(run);
  assert.deepEqual(start.body.prompts.map(p => p.text), puzzle.prompts.map(p => p.text));
  const first = puzzle.prompts[0].answers.find(a => a.aliases?.length), typed = first.aliases[0];
  const suggestion = await s.call('/api/answer', { runId: run, round: 0, answer: typed });
  assert.equal(suggestion.body.correction, first.answer);
  const accepted = await s.call('/api/answer', { runId: run, round: 0, answer: first.answer, confirm: true });
  assert.equal(accepted.body.result.answer, first.answer);
  // the database must accept the secret scores
  await s.env.DB.prepare('INSERT INTO answers(run_id,round,raw_answer,answer,tier,score,created_at) VALUES(?,?,?,?,?,?,?)').bind(run, 5, 'x', 'Jackpot', 'correct', 1000, Date.now()).run();
  await s.env.DB.prepare('INSERT INTO answers(run_id,round,raw_answer,answer,tier,score,created_at) VALUES(?,?,?,?,?,?,?)').bind(run, 6, 'y', 'Oops', 'incorrect', -50, Date.now()).run();
  const rows = (await s.env.DB.prepare('SELECT score FROM answers WHERE run_id=? ORDER BY round').bind(run).all()).results.map(r => r.score);
  assert.deepEqual(rows.slice(-2), [1000, -50]);
  s.env.DB.close();
});

test('the answer review never reveals the secret Correct/Incorrect answers', async () => {
  const s = service();
  let run = null, puzzle = null;
  for (let i = 0; i < 80 && !run; i++) {
    const r = await s.call('/api/start', { mode: 'nhs', fresh: i });
    const p = (await import('../src/nhs.mjs')).buildNhs(r.body.runId);
    if (p.prompts.some(x => x.answers.some(a => a.tier === 'correct'))) { run = r.body.runId; puzzle = p; }
  }
  assert.ok(run, 'found a dive that contains the secret question');
  for (let round = 0; round < 7; round++) { await s.call('/api/answer', { runId: run, round, pass: true }); if (round < 6) await s.call('/api/next', { runId: run }); }
  const review = await s.call('/api/review?run=' + run);
  assert.equal(review.status, 200);
  const tiers = review.body.prompts.flatMap(p => p.answers.map(a => a.tier));
  assert.ok(tiers.length > 0); assert.ok(!tiers.includes('correct') && !tiers.includes('incorrect'));
  s.env.DB.close();
});

test('a live database that has not had migration 0003 still scores the new rarities (no stuck question)', async () => {
  const s = service(['0001_initial.sql', '0002_pause.sql']);   // the OLD layout: score restricted to 0,10,15,30,60,85,100
  const { buildNhs } = await import('../src/nhs.mjs');
  let run = null, target = null;
  for (let i = 0; i < 60 && !target; i++) {
    const start = await s.call('/api/start', { mode: 'nhs', fresh: i });
    const found = buildNhs(start.body.runId).prompts[0].answers.find(a => a.tier === 'uncharted');
    if (found) { run = start.body.runId; target = found; }
  }
  assert.ok(target, 'found a first prompt with an Uncharted answer');
  await s.env.DB.prepare('INSERT INTO answers(run_id,round,raw_answer,answer,tier,score,created_at) VALUES(?,?,?,?,?,?,?)').bind(run, 5, 'old', 'Old Answer', 'plankton', 10, 1).run();
  const r = await s.call('/api/answer', { runId: run, round: 0, answer: target.answer, confirm: true });
  assert.equal(r.status, 200); assert.equal(r.body.result.answer, target.answer);
  assert.equal(r.body.result.score, 45);
  const kept = await s.env.DB.prepare('SELECT answer,score FROM answers WHERE run_id=? AND round=5').bind(run).first();
  assert.deepEqual({ ...kept }, { answer: 'Old Answer', score: 10 });   // nothing saved earlier was lost
  assert.equal(r.body.state.round, 1);           // the dive moved on to the next prompt
  s.env.DB.close();
});
