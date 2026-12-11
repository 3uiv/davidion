import { SITE } from './config.mjs';
import { documents } from './docs.mjs';
import { homePage, infoPage } from './html.mjs';
import { DEMO } from './demo.mjs';
import { buildDive } from './pool.mjs';
import { buildNhs, nhsReady, NHS } from './nhs.mjs';
import { ARCHIVE } from './archive.mjs';
import { TIERS, normalize, matchAnswer, etDate, resetAt, ROUND_MS, PREVIEW_MS } from '../public/rules.mjs';

const cache = new Map();
const json = (data, status = 200, extra = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...extra } });
const fail = (message, status = 400) => json({ error: message }, status);
const TOKEN = /^[a-f0-9-]{36}$/;
const playerId = request => { const t = request.headers.get('X-Player-Token'); return t && TOKEN.test(t) ? t : request.headers.get('Cookie')?.match(/(?:^|;\s*)ok_player=([a-f0-9-]{36})/)?.[1]; };
// Static front-ends (Netlify, GitHub Pages, Surge...) listed in ALLOWED_ORIGINS may call this API cross-site.
// The first database layout only allowed the original scores in answers.score, and INSERT OR IGNORE silently drops a row that
// breaks that rule (so the round never advanced). If the live database has not had migration 0003 yet, apply the same change here.
const ORIGINAL_SCORES = new Set([0, 10, 15, 30, 60, 85, 100]);
const scoreRangeChecked = new WeakSet();
async function ensureScoreRange(env) {
  if (scoreRangeChecked.has(env.DB)) return;
  const run = sql => env.DB.prepare(sql).bind().run();
  const tables = (await env.DB.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name IN ('answers','answers_backup')").bind().all()).results;
  const answers = tables.find(t => t.name === 'answers'), backup = tables.find(t => t.name === 'answers_backup');
  if (answers && /CHECK\s*\(\s*score\s+IN/i.test(answers.sql)) {
    await run('DROP TABLE IF EXISTS answers_backup');
    await run('CREATE TABLE answers_backup AS SELECT run_id,round,raw_answer,answer,tier,score,created_at FROM answers');
    await run('DROP TABLE answers');
  }
  // (also finishes the job if an earlier attempt stopped after the old table was dropped: the copy is kept in answers_backup)
  if (!answers || (answers && /CHECK\s*\(\s*score\s+IN/i.test(answers.sql))) {
    await run('CREATE TABLE answers (run_id TEXT NOT NULL REFERENCES runs(id), round INTEGER NOT NULL, raw_answer TEXT, answer TEXT, tier TEXT, score INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(run_id,round))');
    await run('INSERT OR IGNORE INTO answers(run_id,round,raw_answer,answer,tier,score,created_at) SELECT run_id,round,raw_answer,answer,tier,score,created_at FROM answers_backup');
    await run('DROP TABLE answers_backup');
  }
  scoreRangeChecked.add(env.DB);
}
const allowedOrigins = env => String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
const corsHeaders = (request, env) => { const o = request.headers.get('Origin'); return o && allowedOrigins(env).includes(o) ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'Content-Type, X-Player-Token, X-Dev-Session', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' } : null; };
function headers(response, additional = {}) {
  const h = new Headers(response.headers);
  for (const [k, v] of Object.entries({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'X-Frame-Options': 'SAMEORIGIN', ...additional })) h.set(k, v);
  return new Response(response.body, { status: response.status, headers: h });
}
export function validateReference(today, reveal, date) {
  if (today?.date !== date || reveal?.date !== date || today.prompts?.length !== 7 || reveal.prompts?.length !== 7) throw new Error('Reference puzzle date or round count mismatch');
  return { date, dayNumber: today.dayNumber, source: 'Reference snapshot from krillion.io', prompts: today.prompts.map(p => {
    const source = reveal.prompts.find(r => r.id === p.id && r.text === p.text);
    if (!source?.answers?.length) throw new Error('Missing reference answer set');
    return { id: p.id, text: p.text, answers: source.answers.filter(a => typeof a.answer === 'string' && TIERS[a.tier]).map(a => ({ answer: a.answer, tier: a.tier, ...(a.quip ? { quip: a.quip } : {}), ...(Array.isArray(a.aliases) ? { aliases: a.aliases.filter(x => typeof x === 'string') } : {}) })) };
  }) };
}
export async function syncPuzzle(env, date = etDate()) {
  const ua = `${SITE.name}/1.0 (+${env.SITE_URL || SITE.origin})`; // identify this site honestly to the reference service
  const [t, r] = await Promise.all([
    fetch('https://krillion.io/api/today', { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': ua } }),
    fetch(`https://krillion.io/api/reveal?date=${date}`, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': ua } }),
  ]);
  if (!t.ok || !r.ok) throw new Error(`Reference service unavailable (today: HTTP ${t.status}, reveal: HTTP ${r.status})`);
  const puzzle = validateReference(await t.json(), await r.json(), date);
  await env.DB.prepare('INSERT INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?) ON CONFLICT(date) DO UPDATE SET day_number=excluded.day_number, source=excluded.source, content=excluded.content, updated_at=CURRENT_TIMESTAMP').bind(date, puzzle.dayNumber, puzzle.source, JSON.stringify(puzzle)).run();
  if (env.BUCKET) await env.BUCKET.put(`puzzles/${date}.json`, JSON.stringify(puzzle), { httpMetadata: { contentType: 'application/json' } });
  cache.set(date, puzzle);
  return puzzle;
}
// Backfill: save past daily puzzles straight from krillion.io (the same reference service the daily sync uses),
// so Unlimited has something to replay from day one. Runs only through the token-protected admin endpoint, a few days at a time.
const FIRST_DIVE = '2026-07-16';
const MAX_PUZZLE_BYTES = 1500000;          // D1 rows top out at 2 MB; very large days drop some of their deepest-tier answers to fit
const dayNumberFor = date => Math.floor((Date.parse(date) - Date.parse(FIRST_DIVE)) / 86400000) + 1;
function fitPuzzle(puzzle) {
  let out = puzzle;
  for (let keep = 0.8; JSON.stringify(out).length > MAX_PUZZLE_BYTES && keep > 0.005; keep *= 0.8) {
    out = { ...puzzle, prompts: puzzle.prompts.map(p => {
      const deep = p.answers.filter(a => a.tier === 'deepcut'), kept = new Set(deep.slice(0, Math.floor(deep.length * keep)));
      return { ...p, answers: p.answers.filter(a => a.tier !== 'deepcut' || kept.has(a)) };
    }) };
  }
  return JSON.stringify(out).length > MAX_PUZZLE_BYTES ? null : out;
}
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
export async function backfillPuzzles(env, from, to) {
  const re = /^\d{4}-\d{2}-\d{2}$/, today = etDate();
  if (!re.test(from) || !re.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw new Error('Use from and to as YYYY-MM-DD.');
  const start = Math.max(Date.parse(from), Date.parse(FIRST_DIVE)), end = Math.min(Date.parse(to), Date.parse(today) - 86400000);
  const days = []; for (let t = start; t <= end; t += 86400000) days.push(isoDay(t));
  if (days.length > 15) throw new Error('Ask for 15 days or fewer at a time.');
  const result = { saved: [], skipped: [], failed: [] };
  if (!days.length) return result;
  const have = new Set((await env.DB.prepare('SELECT date FROM puzzles WHERE date BETWEEN ? AND ? AND source=?').bind(days[0], days.at(-1), 'Reference snapshot from krillion.io').all()).results.map(r => r.date));
  const ua = `${SITE.name}/1.0 (+${env.SITE_URL || SITE.origin})`, pause = Number(env.BACKFILL_DELAY_MS ?? 800);
  let first = true;
  for (const date of days) {
    if (have.has(date)) { result.skipped.push(date); continue; }
    if (!first && pause) await new Promise(r => setTimeout(r, pause));
    first = false;
    try {
      const r = await fetch(`https://krillion.io/api/reveal?date=${date}`, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': ua } });
      if (r.status === 429) { result.failed.push({ date, error: 'Rate limited by the reference service; stopped early. Try again later.' }); break; }
      if (!r.ok) throw new Error(`Reference service answered ${r.status}`);
      const reveal = await r.json();
      const fitted = fitPuzzle(validateReference({ ...reveal, dayNumber: reveal.dayNumber ?? dayNumberFor(date) }, reveal, date));
      if (!fitted) throw new Error('Puzzle is too large to store');
      await env.DB.prepare('INSERT INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?) ON CONFLICT(date) DO UPDATE SET day_number=excluded.day_number, source=excluded.source, content=excluded.content, updated_at=CURRENT_TIMESTAMP WHERE puzzles.source<>excluded.source').bind(date, fitted.dayNumber, fitted.source, JSON.stringify(fitted)).run();
      cache.delete(date); result.saved.push(date);
    } catch (e) { result.failed.push({ date, error: e.message }); }
  }
  return result;
}
// Unlimited dives use a run key as their date:
//   u-<run id>               a fresh dive built from the question bank (rebuilt from the id on demand, nothing stored)
//   ur-<YYYY-MM-DD>-<run id> a replay of a past daily puzzle the server saved from the reference service
const NHS_RUN = /^n-[a-f0-9-]{36}$/;   // NHS Edition dives (stored as 'practice' runs so the database needs no change)
const UNLIMITED = /^u-[a-f0-9-]{36}$/;
const REPLAY = /^ur-(\d{4}-\d{2}-\d{2})-[a-f0-9-]{36}$/;
// REPLAY_CHANCE (env, 0 to 1, default 0): every dive is seven random prompts; raise it to mix in whole saved daily puzzles
const SAVED_SOURCE = 'Reference snapshot from krillion.io';
const unlimitedCache = new Map();
function remember(key, puzzle) {
  if (unlimitedCache.size >= 200) unlimitedCache.delete(unlimitedCache.keys().next().value);
  unlimitedCache.set(key, puzzle);
  return puzzle;
}
function unlimitedFor(date) {
  return unlimitedCache.get(date) || remember(date, buildDive(date.slice(2)));
}
// Past daily puzzles are already saved in the puzzles table by syncPuzzle(). Today's is left out so unlimited never spoils it.
async function replayFor(env, key) {
  const cached = unlimitedCache.get(key);
  if (cached) return cached;
  const day = key.match(REPLAY)[1];
  const row = await env.DB.prepare('SELECT content FROM puzzles WHERE date=? AND source=? AND date<?').bind(day, SAVED_SOURCE, etDate()).first();
  let saved = null; try { saved = row && JSON.parse(row.content); } catch {}
  if (!saved || saved.prompts?.length !== 7) return remember(key, { ...buildDive(key.slice(-36)), date: key }); // saved puzzle was cleared: fall back to the bank
  return remember(key, { date: key, dayNumber: 0, source: 'Davidion saved daily', unlimited: true, prompts: saved.prompts });
}
async function pickReplayDay(env) {
  if (Math.random() >= Number(env.REPLAY_CHANCE || 0)) return null;
  const row = await env.DB.prepare('SELECT date FROM puzzles WHERE source=? AND date<? ORDER BY RANDOM() LIMIT 1').bind(SAVED_SOURCE, etDate()).first();
  return row?.date || null;
}
async function puzzleFor(env, date) {
  if (NHS_RUN.test(date)) return unlimitedCache.get(date) || remember(date, buildNhs(date.slice(2)));
  if (UNLIMITED.test(date)) return unlimitedFor(date);
  if (REPLAY.test(date)) return replayFor(env, date);
  if (cache.has(date)) return cache.get(date);
  const row = await env.DB.prepare('SELECT content FROM puzzles WHERE date=?').bind(date).first();
  if (row) { const p = JSON.parse(row.content); cache.set(date, p); return p; }
  if (env.REFERENCE_SYNC === 'true' && date === etDate()) {
    try { return await syncPuzzle(env, date); } catch (e) { console.warn('Puzzle synchronization failed:', e.message); }
  }
  return { ...DEMO, date, dayNumber: Math.floor((Date.parse(date) - Date.parse('2026-07-16')) / 86400000) + 1, sample: true };
}
async function saveSample(env, puzzle) {
  if (puzzle.sample) await env.DB.prepare('INSERT OR IGNORE INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').bind(puzzle.date, puzzle.dayNumber, puzzle.source, JSON.stringify(puzzle)).run();
}
function promptDTO(puzzle) {
  return { date: puzzle.date, dayNumber: puzzle.dayNumber, sample: !!puzzle.sample, source: puzzle.source, resetsAt: puzzle.unlimited ? null : resetAt(puzzle.date), unlimited: !!puzzle.unlimited, prompts: puzzle.prompts.map(({ id, text }) => ({ id, text })) };
}
async function state(env, run) {
  const results = (await env.DB.prepare('SELECT round,raw_answer AS rawAnswer,answer,tier,score FROM answers WHERE run_id=? ORDER BY round').bind(run.id).all()).results;
  const puzzle = await puzzleFor(env, run.date);
  return { ...promptDTO(puzzle), runId: run.id, mode: run.mode, round: run.next_round, roundStart: run.round_start, pausedAt: run.paused_at || null, serverNow: Date.now(), completed: !!run.completed, results, score: results.reduce((s, r) => s + r.score, 0) };
}
async function ownRun(env, id, player) {
  if (!/^[a-f0-9-]{36}$/.test(id || '')) return null;
  return env.DB.prepare('SELECT * FROM runs WHERE id=? AND player=?').bind(id, player || '').first();
}
async function limit(env, request, player) {
  const window = Math.floor(Date.now() / 60000);
  const raw = `${player || ''}|${request.headers.get('CF-Connecting-IP') || 'local'}|${window}`;
  const key = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))].map(x => x.toString(16).padStart(2, '0')).join('');
  const count = await env.DB.prepare('INSERT INTO rate_limits(key,window,count) VALUES(?,?,1) ON CONFLICT(key,window) DO UPDATE SET count=count+1 RETURNING count').bind(key, window).first();
  if (count.count === 1) await env.DB.prepare('DELETE FROM rate_limits WHERE window<?').bind(window - 5).run();
  return count.count <= 100;
}
const DEV_SESSION_MS = 20 * 60 * 1000;
const DEV_TIERS = Object.keys(TIERS);
const enc = new TextEncoder();
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64url = value => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/') + '='.repeat((4-value.length%4)%4)), c => c.charCodeAt(0));
async function devKey(env) {
  if (!env.DEV_PASSCODE || String(env.DEV_PASSCODE).length < 12) return null;
  return crypto.subtle.importKey('raw', enc.encode(String(env.DEV_PASSCODE)), { name:'HMAC', hash:'SHA-256' }, false, ['sign','verify']);
}
async function devLogin(request, env, url, data) {
  const key = await devKey(env);
  if (!key) return fail('Developer access is not configured.',404);
  const window = Math.floor(Date.now()/60000), ip = request.headers.get('CF-Connecting-IP') || 'local';
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`dev-login|${ip}`));
  const rateKey = [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
  await env.DB.prepare('INSERT INTO rate_limits(key,window,count) VALUES(?,?,1) ON CONFLICT(key,window) DO UPDATE SET count=count+1').bind(rateKey,window).run();
  const attempts = await env.DB.prepare('SELECT COALESCE(SUM(count),0) AS count FROM rate_limits WHERE key=? AND window>=?').bind(rateKey,window-14).first();
  if (attempts.count > 5) return fail('Unable to unlock developer tools. Try again later.',429);
  const supplied = typeof data.pin === 'string' ? data.pin : '';
  const expected = new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(String(env.DEV_PASSCODE))));
  const actual = new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(supplied)));
  let mismatch = expected.length ^ actual.length;
  for (let i=0;i<Math.max(expected.length,actual.length);i++) mismatch |= (expected[i]||0) ^ (actual[i]||0);
  if (mismatch !== 0) return fail('Unable to unlock developer tools.',401);
  const claims = { v:1, sid:crypto.randomUUID(), exp:Date.now()+DEV_SESSION_MS, origin:request.headers.get('Origin') || url.origin };
  const payload = b64url(enc.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign('HMAC',key,enc.encode(payload));
  return json({ ok:true, session:`${payload}.${b64url(signature)}`, expiresAt:claims.exp });
}
async function devClaims(request, env, url) {
  try {
    const token = request.headers.get('X-Dev-Session') || '', [payload,signature,extra] = token.split('.');
    if (!payload || !signature || extra) return null;
    const key = await devKey(env); if (!key) return null;
    const claims = JSON.parse(new TextDecoder().decode(unb64url(payload)));
    const origin = request.headers.get('Origin') || url.origin;
    if (claims.v !== 1 || !claims.sid || claims.exp < Date.now() || claims.origin !== origin) return null;
    const valid = await crypto.subtle.verify('HMAC',key,unb64url(signature),enc.encode(payload));
    return valid ? claims : null;
  } catch { return null; }
}
function devPromptFromArchive(index) {
  const entry = ARCHIVE[index]; if (!entry) return null;
  return { id:`archive-${index}`, text:entry.q, answers:Object.entries(entry.t || {}).flatMap(([tier,items])=>items.map(answer=>({answer,tier}))) };
}
function devPromptFromNhs(index) {
  const entry = NHS[index]; if (!entry) return null;
  return { id:`nhs-${index}`, text:entry.q, answers:Object.entries(entry.a || {}).flatMap(([tier,items])=>items.map(x=>typeof x==='string'?{answer:x,tier}:{...x,tier})) };
}
function devSummary(record) {
  const data=JSON.parse(record.data), prompt=data.puzzle.prompts[data.round];
  return { id:record.id, mode:data.mode, source:data.puzzle.source, round:data.round+1, totalRounds:7, score:data.score, forcedTier:data.forcedTier, prompt:prompt?.text || null, expiresAt:record.expires_at };
}
async function devRecord(env, id, claims) {
  const row=await env.DB.prepare('SELECT * FROM dev_sessions WHERE id=? AND owner=? AND expires_at>?').bind(id,claims.sid,Date.now()).first();
  return row || null;
}
async function devEndpoint(request, env, url, path, data, player) {
  if (path==='/api/dev/login' && request.method==='POST') return devLogin(request,env,url,data);
  const claims=await devClaims(request,env,url);
  if (!claims) return fail('Developer session expired or unavailable.',401);
  if (request.method==='GET' && path==='/api/dev/questions') {
    const mode=url.searchParams.get('mode') || 'daily';
    if (mode==='daily') { const p=await puzzleFor(env,etDate()); return json(p.prompts.map((q,i)=>({id:String(i),text:q.text}))); }
    if (mode==='nhs') return json(NHS.map((q,i)=>({id:String(i),text:q.q})));
    if (mode==='unlimited') return json(ARCHIVE.map((q,i)=>({id:String(i),text:q.q})));
    return fail('Unknown test mode.');
  }
  if (request.method==='GET' && path==='/api/dev/health') {
    const [db,counts]=await Promise.all([
      env.DB.prepare('SELECT 1 AS ok').first(),
      env.DB.prepare('SELECT (SELECT COUNT(*) FROM puzzles) AS puzzles,(SELECT COUNT(*) FROM runs) AS runs,(SELECT COUNT(*) FROM dev_sessions WHERE expires_at>?) AS active_dev_sessions').bind(Date.now()).first(),
    ]);
    return json({ok:true,database:!!db?.ok,devStorage:true,archiveQuestions:ARCHIVE.length,nhsQuestions:NHS.length,...counts});
  }
  if (request.method==='GET' && path==='/api/dev/state') {
    const id=url.searchParams.get('id'); const row=await devRecord(env,id,claims);
    return row?json(devSummary(row)):fail('Test session not found.',404);
  }
  if (request.method!=='POST') return fail('Unknown endpoint.',404);
  if (path==='/api/dev/start') {
    const mode=['daily','unlimited','nhs'].includes(data.mode)?data.mode:'daily';
    let puzzle;
    if (mode==='daily') puzzle=await puzzleFor(env,etDate());
    else if (mode==='nhs') puzzle=buildNhs(crypto.randomUUID());
    else puzzle=buildDive(crypto.randomUUID());
    let selected=null;
    if (data.questionId!==undefined && data.questionId!==null && data.questionId!=='') {
      const index=Number(data.questionId);
      selected=mode==='daily'?puzzle.prompts[index]:mode==='nhs'?devPromptFromNhs(index):devPromptFromArchive(index);
      if (!Number.isInteger(index) || !selected) return fail('That question is not available in this mode.');
      const rest=puzzle.prompts.filter(p=>p.text!==selected.text);
      puzzle={...puzzle,prompts:[selected,...rest].slice(0,7)};
    }
    const id=crypto.randomUUID(), record={mode,puzzle,round:0,score:0,forcedTier:null};
    const now=Date.now();
    await env.DB.prepare('INSERT INTO dev_sessions(id,owner,data,created_at,expires_at) VALUES(?,?,?,?,?)').bind(id,claims.sid,JSON.stringify(record),now,now+DEV_SESSION_MS).run();
    await env.DB.prepare('DELETE FROM dev_sessions WHERE expires_at<?').bind(now).run();
    return json(devSummary({id,data:JSON.stringify(record),expires_at:now+DEV_SESSION_MS}));
  }
  if (path==='/api/dev/action') {
    const row=await devRecord(env,data.id,claims); if(!row)return fail('Test session not found.',404);
    const state=JSON.parse(row.data);
    if (data.action==='jump') {
      const round=Number(data.round); if(!Number.isInteger(round)||round<1||round>7)return fail('Choose a round from 1 to 7.');
      state.round=round-1; state.forcedTier=null;
    } else if (data.action==='force-rarity') {
      if(!DEV_TIERS.includes(data.tier))return fail('Unknown rarity.');
      state.forcedTier=data.tier; state.score=TIERS[data.tier].score;
    } else if (data.action==='set-score') {
      const score=Number(data.score); if(!Number.isInteger(score)||score < -9999||score>9999)return fail('Score must be a whole number between -9999 and 9999.');
      state.score=score;
    } else return fail('Unknown test action.');
    await env.DB.prepare('UPDATE dev_sessions SET data=? WHERE id=? AND owner=?').bind(JSON.stringify(state),row.id,claims.sid).run();
    return json(devSummary({...row,data:JSON.stringify(state)}));
  }
  if (path==='/api/dev/peek') {
    const row=await devRecord(env,data.id,claims); if(!row)return fail('Test session not found.',404);
    const state=JSON.parse(row.data), prompt=state.puzzle.prompts[state.round];
    return json({question:prompt.text,answers:prompt.answers.map(a=>({answer:a.answer,tier:a.tier,aliases:a.aliases||[]})).sort((a,b)=>(TIERS[b.tier]?.score||0)-(TIERS[a.tier]?.score||0)||a.answer.localeCompare(b.answer))});
  }
  if (path==='/api/dev/reset-progress') {
    if(!player)return fail('No browser progress identifier was found.',403);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM answers WHERE run_id IN (SELECT id FROM runs WHERE player=?)').bind(player),
      env.DB.prepare('DELETE FROM runs WHERE player=?').bind(player),
      env.DB.prepare('DELETE FROM feedback WHERE player=?').bind(player),
    ]);
    return json({ok:true,reset:'Only this browser’s saved game records and feedback were cleared.'});
  }
  return fail('Unknown endpoint.',404);
}

async function api(request, env, url) {
  const date = etDate(), path = url.pathname, player = playerId(request);
  if (request.method === 'GET' && path === '/api/today') return json(promptDTO(await puzzleFor(env, date)));
  if (request.method === 'GET' && path === '/api/health') return json({ ok: true, name: SITE.name, database: !!(await env.DB.prepare('SELECT 1 AS ok').first()), storage: !!env.BUCKET });
  if (path.startsWith('/api/dev/')) {
    if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin && !corsHeaders(request, env)) return fail('Cross-origin requests are not accepted.',403);
    if (request.method === 'GET') return devEndpoint(request,env,url,path,{},player);
    if (request.method !== 'POST') return fail('Unknown endpoint.',404);
    if (Number(request.headers.get('Content-Length') || 0) > 8000) return fail('Request is too large.',413);
    let data; try { const raw=await request.text(); if(raw.length>8000)return fail('Request is too large.',413); data=JSON.parse(raw); } catch { return fail('Invalid request.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('Invalid request.');
    if (path !== '/api/dev/login' && !await limit(env,request,player)) return fail('Too many requests. Take a breath and try again.',429);
    return devEndpoint(request,env,url,path,data,player);
  }
  if (request.method === 'GET' && path === '/api/state') {
    const run = await ownRun(env, url.searchParams.get('run'), player);
    return run ? json(await state(env, run)) : fail('Dive not found on this browser.', 404);
  }
  if (request.method === 'GET' && path === '/api/review') {
    const run = await ownRun(env, url.searchParams.get('run'), player);
    if (!run?.completed) return fail('Finish your dive before opening the answer sheet.', 403);
    const puzzle = await puzzleFor(env, run.date);
    const population = (await env.DB.prepare("SELECT r.id,SUM(a.score) AS score FROM runs r JOIN answers a ON a.run_id=r.id WHERE r.date=? AND r.mode='daily' AND r.completed=1 GROUP BY r.id").bind(run.date).all()).results;
    const own = await state(env, run);
    const others = population.filter(p => p.id !== run.id);
    const dist = Array.from({ length: 71 }, () => 0);
    others.forEach(p => dist[Math.min(70, Math.floor(p.score / 10))]++);
    return json({ prompts: puzzle.prompts.map(p => ({ ...p, answers: p.answers.filter(a => !TIERS[a.tier].secret).map(a => ({ ...a, score: TIERS[a.tier].score })).sort((a,b) => b.score - a.score || a.answer.localeCompare(b.answer)) })), population: others.length, betterThan: others.length >= 5 ? Math.round(others.filter(p => p.score < own.score).length / others.length * 100) : null, dist });
  }
  if (request.method !== 'POST') return fail('Unknown endpoint.', 404);
  if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin && !corsHeaders(request, env)) return fail('Cross-origin requests are not accepted.', 403);
  if (Number(request.headers.get('Content-Length') || 0) > 8000) return fail('Request is too large.', 413);
  if (!await limit(env, request, player)) return fail('Too many requests. Take a breath and try again.', 429);
  let data; try { const raw = await request.text(); if (raw.length > 8000) return fail('Request is too large.', 413); data = JSON.parse(raw); } catch { return fail('Invalid request.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('Invalid request.');
  if (path === '/api/start') {
    const id = player || crypto.randomUUID(), nhs = data.mode === 'nhs', mode = data.practice === true || nhs ? 'practice' : 'daily';
    if (nhs && !nhsReady()) return fail('NHS Edition is coming soon.', 409);
    let run;
    if (mode === 'daily') {
      const puzzle = await puzzleFor(env, date); await saveSample(env, puzzle);
      run = await env.DB.prepare("SELECT * FROM runs WHERE player=? AND date=? AND mode='daily'").bind(id, date).first();
      if (!run) {
        await env.DB.prepare('INSERT OR IGNORE INTO runs(id,player,date,mode,round_start,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(), id, date, mode, Date.now() + PREVIEW_MS, Date.now()).run();
        run = await env.DB.prepare("SELECT * FROM runs WHERE player=? AND date=? AND mode='daily'").bind(id, date).first();
      }
    } else {
      // Unlimited: a brand-new dive from the big question bank, or sometimes a replay of a saved past daily puzzle. It never touches today's daily puzzle or streaks.
      const rid = crypto.randomUUID();
      const replayDay = nhs ? null : await pickReplayDay(env), key = nhs ? `n-${rid}` : replayDay ? `ur-${replayDay}-${rid}` : `u-${rid}`;
      await env.DB.prepare('INSERT OR IGNORE INTO runs(id,player,date,mode,round_start,created_at) VALUES(?,?,?,?,?,?)').bind(rid, id, key, mode, Date.now() + PREVIEW_MS, Date.now()).run();
      run = await ownRun(env, rid, id);
    }
    return json({ ...(await state(env, run)), playerToken: id }, 200, { 'Set-Cookie': `ok_player=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${url.protocol === 'https:' ? '; Secure' : ''}` });
  }
  if (path === '/api/pause') {
    const run = await ownRun(env,data.runId,player);
    if (!run) return fail('Dive not found.',404);
    if (data.paused === true && !run.completed && run.round_start !== null && !run.paused_at && Date.now() <= run.round_start + ROUND_MS) {
      await env.DB.prepare('UPDATE runs SET paused_at=? WHERE id=? AND paused_at IS NULL').bind(Date.now(),run.id).run();
    } else if (data.paused === false && run.paused_at) {
      await env.DB.prepare('UPDATE runs SET round_start=round_start+?-paused_at,paused_at=NULL WHERE id=? AND paused_at IS NOT NULL').bind(Date.now(),run.id).run();
    }
    return json(await state(env,await ownRun(env,run.id,player)));
  }
  if (path === '/api/next') {
    const run = await ownRun(env, data.runId, player);
    if (!run) return fail('Dive not found.',404);
    if (run.paused_at) return fail('Close the menu to resume your dive.',409);
    if (!run.completed && run.round_start === null) await env.DB.prepare('UPDATE runs SET round_start=? WHERE id=? AND round_start IS NULL AND completed=0').bind(Date.now()+PREVIEW_MS,run.id).run();
    return json(await state(env, await ownRun(env,run.id,player)));
  }
  if (path === '/api/answer') {
    const run = await ownRun(env,data.runId,player);
    if (!run) return fail('Dive not found.',404);
    if (run.paused_at) return fail('Close the menu to resume your dive.',409);
    if (run.completed || run.round_start === null || data.round !== run.next_round) return json({ state: await state(env, run), alreadyScored: true });
    if (Date.now() < run.round_start && env.LOCAL_DEVELOPMENT !== 'true') return fail('The answer window has not opened yet.',409);
    const puzzle = await puzzleFor(env,run.date), prompt = puzzle.prompts[run.next_round];
    const pass = data.pass === true;   // PASS: skip this prompt for 0 points (still uses the round, so it can't be replayed)
    const raw = !pass && typeof data.answer === 'string' ? data.answer.trim().slice(0,256) : '';
    const late = Date.now() > run.round_start + ROUND_MS;
    // A small network grace period applies only to the client's timed submission.
    // A late manual request cannot revive an expired answer window.
    const timely = !late || (data.timeout === true && Date.now() <= run.round_start + ROUND_MS + 1500);
    const match = raw && timely ? matchAnswer(raw,prompt.answers) : null;
    if (!match && raw && !late && !data.timeout) return json({ rejected: true, message: `“${raw}”: no echo. try again` });
    if (match?.correction && data.confirm !== true && !late && !data.timeout && data.previewCorrection !== false) return json({ correction: match.answer, original: raw });
    const result = { round: run.next_round, rawAnswer: raw || null, answer: match?.answer || null, tier: match?.tier || null, score: match ? TIERS[match.tier].score : 0, quip: match?.quip || null, promptText: prompt.text };
    const now = Date.now();
    if (!ORIGINAL_SCORES.has(result.score)) await ensureScoreRange(env);   // NHS tiers score 45 / 1000 / -50
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO answers(run_id,round,raw_answer,answer,tier,score,created_at) SELECT id,?,?,?,?,?,? FROM runs WHERE id=? AND next_round=? AND round_start IS NOT NULL AND completed=0').bind(result.round,result.rawAnswer,result.answer,result.tier,result.score,now,run.id,result.round),
      env.DB.prepare('UPDATE runs SET next_round=?,round_start=NULL,completed=? WHERE id=? AND next_round=? AND EXISTS(SELECT 1 FROM answers WHERE run_id=? AND round=?)').bind(result.round+1,result.round===6?1:0,run.id,result.round,run.id,result.round),
    ]);
    const fresh = await state(env, await ownRun(env,run.id,player));
    const accepted = fresh.results.find(r => r.round === result.round);
    return json({ result: { ...result, ...accepted }, state: fresh });
  }
  if (path === '/api/feedback') {
    if (!player) return fail('Play a dive first.',403);
    const text = String(data.text || '').trim().slice(0,1000), kind = data.kind === 'suggestion' ? 'suggestion' : 'rating';
    if (!text) return fail('Please enter a message.');
    const existing = await env.DB.prepare('SELECT COUNT(*) AS n FROM feedback WHERE player=? AND date=?').bind(player,date).first();
    if (existing.n >= 3) return fail('Thanks — enough feedback for today.',429);
    await env.DB.prepare('INSERT INTO feedback(player,date,kind,text,created_at) VALUES(?,?,?,?,?)').bind(player,date,kind,text,Date.now()).run();
    return json({ ok:true });
  }
  if (path === '/api/admin/sync') {
    if (!env.ADMIN_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.ADMIN_TOKEN}`) return fail('Not found.',404);
    const p = await syncPuzzle(env,date); return json({ date:p.date, rounds:p.prompts.length });
  }
  if (path === '/api/admin/backfill') {
    if (!env.ADMIN_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.ADMIN_TOKEN}`) return fail('Not found.',404);
    try { return json(await backfillPuzzles(env, String(data.from || ''), String(data.to || ''))); } catch (e) { return fail(e.message); }
  }
  return fail('Unknown endpoint.',404);
}
export default {
  async fetch(request,env,ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        const cors = corsHeaders(request, env);
        if (request.method === 'OPTIONS') return cors ? new Response(null, { status: 204, headers: cors }) : headers(fail('Cross-origin requests are not accepted.', 403));
        return headers(await api(request,env,url), cors || {});
      }
      if (!['GET','HEAD'].includes(request.method)) return headers(fail('Method not allowed.',405));
      const docs = documents();
      if (docs[url.pathname]) return headers(new Response(request.method==='HEAD'?null:docs[url.pathname],{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-cache'}}));
      if (url.pathname === '/') return headers(new Response(request.method==='HEAD'?null:homePage(url.searchParams.get('lang') === 'zh' ? 'zh':'en',env),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}}));
      if (['/privacy','/about'].includes(url.pathname)) return headers(new Response(request.method==='HEAD'?null:infoPage(url.pathname),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'public, max-age=300'}}));
      if (url.pathname === '/robots.txt') return headers(new Response('User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: '+SITE.origin+'/sitemap.xml\n',{headers:{'Content-Type':'text/plain; charset=utf-8'}}));
      if (url.pathname === '/sitemap.xml') return headers(new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/about','/privacy'].map(p=>`<url><loc>${SITE.origin}${p}</loc></url>`).join('')+'</urlset>',{headers:{'Content-Type':'application/xml; charset=utf-8'}}));
      if (url.pathname === '/BingSiteAuth.xml' && env.BING_VERIFY) return headers(new Response(`<?xml version="1.0"?><users><user>${env.BING_VERIFY.replace(/[^a-zA-Z0-9]/g,'')}</user></users>`,{headers:{'Content-Type':'application/xml'}}));
      // R2 is private: expose only deliberately public, versioned assets.
      if (url.pathname.startsWith('/media/')) {
        const key=url.pathname.slice(7);
        if (!/^assets\/[a-zA-Z0-9/_.-]+$/.test(key)||key.includes('..')) return fail('Not found.',404);
        const object=await env.BUCKET?.get(key);
        if(!object)return fail('Not found.',404);
        const h=new Headers({'Cache-Control':'public, max-age=86400'});object.writeHttpMetadata(h);h.set('ETag',object.httpEtag);
        return headers(new Response(request.method==='HEAD'?null:object.body,{headers:h}));
      }
      const asset = await env.ASSETS.fetch(request);
      return headers(asset, asset.ok ? { 'Cache-Control': url.pathname.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : 'public, max-age=300' } : {});
    } catch (e) { console.error('Request failed:',e.message); return headers(fail('The signal is temporarily lost. Please retry.',503)); }
  },
  async scheduled(event,env,ctx) { ctx.waitUntil(syncPuzzle(env).catch(e=>console.error('Scheduled reference sync failed:',e.message))); },
};
