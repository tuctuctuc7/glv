const test=require('node:test'),assert=require('node:assert/strict');
const cron=require('../api/glv-meta-ads/cron.js')._test;
const {environment}=require('./helpers/mad-independent-fixture.cjs');
const run=options=>cron.runRefresh('synthetic',false,{timeoutMs:30000,...options});
for(const mode of ['full','pending','partial','invalid','incomplete','range','missing'])test(`owner refuses reuse: ${mode}`,()=>environment(async h=>{
 await run();
 if(mode==='pending')h.store.set('glv:history:force',JSON.stringify({status:'pending',requested_at:new Date().toISOString()}));
 if(['invalid','incomplete','range'].includes(mode)){
  const key='glv:v1:continuation:last_month',r=JSON.parse(h.store.get(key));
  if(mode==='invalid')r.stats.publication_sha256='bad';
  if(mode==='incomplete')r.stats.daily.creator_complete=false;
  if(mode==='range'){const key='glv:ads:last_month',p=JSON.parse(h.store.get(key));p.range.since='2020-01-01';h.store.set(key,JSON.stringify(p));}
  h.store.set(key,JSON.stringify(r));
 }
 if(mode==='missing')h.store.delete('glv:v1:continuation:last_month');
 const result=mode==='partial'?await cron.runRefresh('synthetic',true,{timeoutMs:30000}):await run({fullHistory:mode==='full'});
 assert.equal(result.summaries.find(s=>s.preset==='last_month').reused,undefined);
 if(['full','pending','partial'].includes(mode))assert.equal(result.summaries.filter(s=>s.reused).length,0);
}));
test('Prague midnight rejects previous-day receipts even when last-month range is unchanged',()=>environment(async h=>{
 const RealDate=Date;let clock=RealDate.parse('2026-12-02T22:59:59Z');
 global.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}};
 try{
  await run();assert.equal((await run()).summaries.filter(s=>s.reused).length,6);
  clock=RealDate.parse('2026-12-02T23:00:01Z');
  const result=await run();assert.equal(result.summaries.filter(s=>s.reused).length,0);
  assert.deepEqual(result.allErrors,[]);
 }finally{global.Date=RealDate;}
}));

test('failed preset is retried while successful presets are reused on bounded continuation',()=>environment(async h=>{
 const original=global.fetch,range=cron.monthRange('last_14d',false);let fail=true;
 global.fetch=async(url,options)=>{
  const u=new URL(url);
  if(fail&&u.hostname==='graph.facebook.com'&&u.searchParams.get('time_range')===JSON.stringify(range))return {ok:false,status:403,json:async()=>({error:{code:190}})};
  return original(url,options);
 };
 const first=await run();assert.ok(first.allErrors.length);
 assert.equal(first.summaries[0].preset,'last_month');
 fail=false;const resumed=await run();assert.deepEqual(resumed.allErrors,[]);
 assert.equal(resumed.summaries.filter(s=>s.reused).length,5);
 assert.equal(resumed.summaries.find(s=>s.preset==='last_14d').reused,undefined);
}));

test('owner prioritizes WL and resumes verified same-day bundles without rewriting source bytes',()=>environment(async h=>{
 const first=await run();assert.deepEqual(first.allErrors,[]);
 assert.equal(first.summaries[0].preset,'last_month');
 const before=new Map(h.store);const second=await run();assert.deepEqual(second.allErrors,[]);
 assert.equal(second.summaries.filter(s=>s.reused).length,6);
 for(const [key,bytes] of before)if(/^glv:(ads|daily|aggregate|published):/.test(key))assert.equal(h.store.get(key),bytes);
 for(const key of Object.keys(first.hashes))if(!key.includes('promo_formats'))assert.equal(second.hashes[key],first.hashes[key]);
}));
