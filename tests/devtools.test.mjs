import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.mjs';
import { homePage } from '../src/html.mjs';

function makeService(){
  const db=new DatabaseSync(':memory:');
  for(const file of ['0001_initial.sql','0002_pause.sql','0003_score_range.sql','0004_devtools.sql'])db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  const prepare=sql=>({bind(...args){const s=db.prepare(sql);return{async first(){return s.get(...args)||null},async all(){return{results:s.all(...args)}},async run(){const r=s.run(...args);return{success:true,meta:{changes:Number(r.changes)}}}}},async first(){return db.prepare(sql).get()||null}});
  const env={DB:{prepare,async batch(statements){db.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}},LOCAL_DEVELOPMENT:'true',REFERENCE_SYNC:'false',DEV_PASSCODE:'a-new-test-passcode-9842',ASSETS:{fetch:async()=>new Response('not found',{status:404})}};
  return {env,db,async call(path,data,headers={}){const method=data===undefined?'GET':'POST';const r=await worker.fetch(new Request('http://localhost:3051'+path,{method,headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...headers},...(data===undefined?{}:{body:JSON.stringify(data)})}),env,{});return{status:r.status,body:await r.json(),headers:r.headers};}};
}
async function login(s,headers={}){const r=await s.call('/api/dev/login',{pin:s.env.DEV_PASSCODE},headers);assert.equal(r.status,200);return r.body.session;}

test('developer endpoints require a valid short-lived signed session and never expose answer lists publicly',async()=>{
  const s=makeService();
  assert.equal((await s.call('/api/dev/questions?mode=unlimited')).status,401);
  assert.equal((await s.call('/api/dev/peek',{id:'not-a-session'})).status,401);
  assert.equal((await s.call('/api/dev/login',{pin:'wrong-passcode'})).status,401);
  const session=await login(s),h={'X-Dev-Session':session};
  const questions=await s.call('/api/dev/questions?mode=unlimited',undefined,h);
  assert.equal(questions.status,200);assert.ok(questions.body.length>0);
  const daily=await s.call('/api/today');assert.equal(daily.status,200);assert.equal(Object.hasOwn(daily.body.prompts[0],'answers'),false);
  const health=await s.call('/api/dev/health',undefined,h);assert.equal(health.status,200);assert.equal(health.body.ok,true);
  s.db.close();
});

test('developer test sessions support mode/question selection, jump, rarity, score and private answer peek',async()=>{
  const s=makeService(),session=await login(s),h={'X-Dev-Session':session};
  const questions=await s.call('/api/dev/questions?mode=daily',undefined,h);
  const started=await s.call('/api/dev/start',{mode:'daily',questionId:'0'},h);assert.equal(started.status,200);assert.equal(started.body.mode,'daily');assert.equal(started.body.round,1);
  const peek=await s.call('/api/dev/peek',{id:started.body.id},h);assert.equal(peek.status,200);assert.equal(peek.body.question,questions.body[0].text);assert.ok(peek.body.answers.length>0);
  const jump=await s.call('/api/dev/action',{id:started.body.id,action:'jump',round:7},h);assert.equal(jump.body.round,7);
  const force=await s.call('/api/dev/action',{id:started.body.id,action:'force-rarity',tier:'krillion'},h);assert.equal(force.body.forcedTier,'krillion');assert.equal(force.body.score,100);
  const score=await s.call('/api/dev/action',{id:started.body.id,action:'set-score',score:4321},h);assert.equal(score.body.score,4321);
  assert.equal((await s.call('/api/dev/action',{id:started.body.id,action:'set-score',score:100000},h)).status,400);
  const nhs=await s.call('/api/dev/start',{mode:'nhs'},h);assert.equal(nhs.body.mode,'nhs');
  const unlimited=await s.call('/api/dev/start',{mode:'unlimited'},h);assert.equal(unlimited.body.mode,'unlimited');
  s.db.close();
});

test('developer session is bound to its origin and secret; login attempts are rate limited',async()=>{
  const s=makeService(),session=await login(s),h={'X-Dev-Session':session};
  const wrongOrigin=await s.call('/api/dev/health',undefined,{...h,Origin:'https://attacker.example'});assert.equal(wrongOrigin.status,403);
  s.env.DEV_PASSCODE='rotated-secret-value-123';
  assert.equal((await s.call('/api/dev/health',undefined,h)).status,401);
  s.env.DEV_PASSCODE='a-new-test-passcode-9842';
  const rate=makeService();for(let i=0;i<5;i++)await rate.call('/api/dev/login',{pin:'bad-passcode'});
  assert.equal((await rate.call('/api/dev/login',{pin:rate.env.DEV_PASSCODE})).status,429);
  s.db.close();rate.db.close();
});

test('reset progress removes only the requesting browser records and leaves other players intact',async()=>{
  const s=makeService(),session=await login(s),h={'X-Dev-Session':session,'X-Player-Token':'11111111-1111-4111-8111-111111111111'};
  const own=await s.call('/api/start',{},h);assert.equal(own.status,200);
  const other=await s.call('/api/start',{}, {'X-Player-Token':'22222222-2222-4222-8222-222222222222'});assert.equal(other.status,200);
  const reset=await s.call('/api/dev/reset-progress',{},h);assert.equal(reset.status,200);
  const mine=await s.env.DB.prepare('SELECT COUNT(*) AS n FROM runs WHERE player=?').bind('11111111-1111-4111-8111-111111111111').first();
  const theirs=await s.env.DB.prepare('SELECT COUNT(*) AS n FROM runs WHERE player=?').bind('22222222-2222-4222-8222-222222222222').first();
  assert.equal(mine.n,0);assert.equal(theirs.n,1);
  s.db.close();
});


test('developer session expires after twenty minutes and the hidden UI is present without embedding credentials',async()=>{
  const s=makeService(),session=await login(s),h={'X-Dev-Session':session};
  const original=Date.now;
  try { Date.now=()=>original()+21*60*1000; assert.equal((await s.call('/api/dev/health',undefined,h)).status,401); }
  finally { Date.now=original; }
  const html=homePage();assert.ok(html.includes('id="dev-dialog"'));assert.ok(html.includes('id="dev-pin"'));assert.ok(html.includes('type="password"'));
  const app=readFileSync(new URL('../public/app.mjs',import.meta.url),'utf8');assert.ok(app.includes("'0987654321'"));
  assert.ok(!html.includes(s.env.DEV_PASSCODE));s.db.close();
});
