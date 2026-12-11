import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.mjs';

function database(){
  const db=new DatabaseSync(':memory:');
  for(const f of ['0001_initial.sql','0002_pause.sql','0003_score_range.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
  const prepare=sql=>({bind(...args){const s=db.prepare(sql);return{async first(){return s.get(...args)||null},async all(){return{results:s.all(...args)}},async run(){const r=s.run(...args);return{success:true,meta:{changes:Number(r.changes)}}}}},async first(){return db.prepare(sql).get()||null}});
  return{prepare,async batch(st){db.exec('BEGIN');try{const r=[];for(const s of st)r.push(await s.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
}
const env={DB:database(),BUCKET:{put:async()=>{},get:async()=>null},LOCAL_DEVELOPMENT:'true',REFERENCE_SYNC:'false',ASSETS:{fetch:async()=>new Response('nf',{status:404})},ALLOWED_ORIGINS:'https://mirror.netlify.app, https://me.github.io/'};
const call=(path,{method='GET',origin,token,body}={})=>worker.fetch(new Request('https://api.example.workers.dev'+path,{method,headers:{...(origin?{Origin:origin}:{}),...(token?{'X-Player-Token':token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env,{});

test('preflight is answered only for allow-listed origins',async()=>{
  const ok=await call('/api/start',{method:'OPTIONS',origin:'https://mirror.netlify.app'});
  assert.equal(ok.status,204);assert.equal(ok.headers.get('Access-Control-Allow-Origin'),'https://mirror.netlify.app');
  assert.match(ok.headers.get('Access-Control-Allow-Headers'),/X-Player-Token/);assert.match(ok.headers.get('Access-Control-Allow-Headers'),/X-Dev-Session/);
  assert.equal((await call('/api/start',{method:'OPTIONS',origin:'https://me.github.io'})).status,204,'trailing slash in the list is tolerated');
  assert.equal((await call('/api/start',{method:'OPTIONS',origin:'https://evil.example'})).status,403);
});
test('unknown origins cannot POST, allow-listed ones get CORS headers',async()=>{
  const bad=await call('/api/start',{method:'POST',origin:'https://evil.example',body:{practice:true}});
  assert.equal(bad.status,403);assert.equal(bad.headers.get('Access-Control-Allow-Origin'),null);
  const good=await call('/api/start',{method:'POST',origin:'https://mirror.netlify.app',body:{practice:true}});
  assert.equal(good.status,200);assert.equal(good.headers.get('Access-Control-Allow-Origin'),'https://mirror.netlify.app');
});
test('player token identifies the same daily run without any cookie',async()=>{
  const first=await call('/api/start',{method:'POST',origin:'https://mirror.netlify.app',body:{}});
  const a=await first.json();assert.match(a.playerToken,/^[a-f0-9-]{36}$/);
  const again=await (await call('/api/start',{method:'POST',origin:'https://mirror.netlify.app',token:a.playerToken,body:{}})).json();
  assert.equal(again.playerToken,a.playerToken);
  assert.equal(JSON.stringify(again.runId??again.id??null),JSON.stringify(a.runId??a.id??null),'same daily run is resumed');
});
test('same-origin requests still work with no allow-list',async()=>{
  const r=await worker.fetch(new Request('https://x.test/api/start',{method:'POST',headers:{Origin:'https://x.test','Content-Type':'application/json'},body:'{"practice":true}'}),{...env,ALLOWED_ORIGINS:''},{});
  assert.equal(r.status,200);
});
