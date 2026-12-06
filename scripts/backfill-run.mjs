// Saves past daily puzzles from krillion.io into your live Davidion database so Unlimited can replay them.
// Usage (Windows cmd, from the project folder):
//   set ADMIN_TOKEN=your-secret
//   node scripts/backfill-run.mjs https://davidion.bootddpr.workers.dev
// Safe to run again: days that are already saved are skipped. It asks for 15 days at a time, gently.
const base = (process.argv[2] || '').replace(/\/$/, ''), token = process.env.ADMIN_TOKEN;
if (!/^https?:\/\//.test(base) || !token) { console.error('Usage: set ADMIN_TOKEN=... then: node scripts/backfill-run.mjs https://YOUR-WORKER-ADDRESS'); process.exit(1); }
const FIRST = Date.parse('2026-07-16'), DAY = 86400000, iso = t => new Date(t).toISOString().slice(0, 10);
const yesterday = Date.parse(new Date(Date.now() - DAY).toISOString().slice(0, 10));   // the server also skips today and any day not finished in New York
let saved = 0, skipped = 0, failed = 0;
for (let t = FIRST; t <= yesterday; t += 15 * DAY) {
  const from = iso(t), to = iso(Math.min(t + 14 * DAY, yesterday));
  const r = await fetch(`${base}/api/admin/backfill`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ from, to }) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) { console.error(`${from} to ${to}: ${r.status} ${body.error || ''}`); process.exit(1); }
  saved += body.saved.length; skipped += body.skipped.length; failed += body.failed.length;
  console.log(`${from} to ${to}: saved ${body.saved.length}, already had ${body.skipped.length}, failed ${body.failed.length}`);
  for (const f of body.failed) console.log(`   ${f.date}: ${f.error}`);
  if (body.failed.some(f => /Rate limited/.test(f.error))) { console.log('Stopping: wait a while, then run it again.'); break; }
}
console.log(`Done. Saved ${saved}, already had ${skipped}, failed ${failed}.`);
