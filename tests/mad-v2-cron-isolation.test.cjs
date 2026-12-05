'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHandler}=require('../api/glv-meta-ads-v2/cron.js')._test;
const env={CRON_SECRET:'test-only',FB_ACCESS_TOKEN:'tuc-test',GLV_MAD_V2_FB_ACCESS_TOKEN:'tglv-test',GLV_MAD_V2_ENABLED:'1',KV_REST_API_URL:'https://redis.test',KV_REST_API_TOKEN:'redis-test'};
async function invoke(handler,query={},headers={authorization:'Bearer test-only'},method='GET'){
 let status,body;await handler({method,query,headers},{setHeader(){},status(s){status=s;return this;},json(b){body=b;}});return {status,body};
}
test('V2 cron authenticates and rejects unscoped or current-day work before refresh',async()=>{
 let calls=0;const handler=createHandler({env,refresh:async()=>{calls++;return {verified:true};}});
 assert.equal((await invoke(handler,{mode:'morning'},{})).status,401);
 for(const query of [{},{mode:'other'},{mode:'late',include_today:'1'},{mode:'late',full_history:'1'}])assert.equal((await invoke(handler,query)).status,400);
 assert.equal((await invoke(handler,{mode:'late'},undefined,'POST')).status,405);
 assert.equal(calls,0);
});
test('morning and late reach the isolated coordinator with explicit account credential routing',async()=>{
 const seen=[];const handler=createHandler({env,refresh:async options=>{seen.push(options);return {verified:true,mode:options.mode,through:'2026-11-14',summaries:[],errors:[]};}});
 for(const mode of ['morning','late']){const result=await invoke(handler,{mode});assert.equal(result.status,200);assert.equal(result.body.ok,true);assert.equal(result.body.mode,mode);}
 assert.deepEqual(seen.map(o=>o.mode),['morning','late']);
 for(const o of seen){assert.equal(o.tokenFor({id:'359758259164738'}),'tuc-test');assert.equal(o.tokenFor({id:'1021777267558882'}),'tglv-test');assert.throws(()=>o.tokenFor({id:'invalid'}));assert.equal(typeof o.redis,'function');assert.equal(o.force,false);}
});
test('failed or incomplete V2 completion never claims success and returns no internal exception',async()=>{
 const failed=createHandler({env,refresh:async()=>({verified:false,errors:['budget'],summaries:[]})});assert.equal((await invoke(failed,{mode:'late'})).status,503);
 const thrown=createHandler({env,refresh:async()=>{throw Error('sensitive internal detail');}});const result=await invoke(thrown,{mode:'late'});assert.equal(result.status,500);assert.doesNotMatch(JSON.stringify(result.body),/sensitive internal/);
});
test('bearer-protected audit reads published consumers without source refresh',async()=>{
 let reads=0,refreshes=0;const handler=createHandler({env,refresh:async()=>{refreshes++;},audit:async options=>{reads++;assert.equal(options.includePayload,true);assert.deepEqual(options.presets,['last_7d']);return {verified:true,presets:[{preset:'last_7d',payloads:{CZK:{daily:{rows:[]},ads:{rows:['excluded']}},USD:{daily:{rows:['excluded']}}}}]};}});
 const query={mode:'audit',include_payload:'1',preset:'last_7d',type:'daily',currency:'CZK'};
 assert.equal((await invoke(handler,query,{})).status,401);
 const result=await invoke(handler,query);
 assert.equal(result.status,200);assert.equal(result.body.read_only,true);assert.equal(reads,1);assert.equal(refreshes,0);
 assert.deepEqual(result.body.presets[0].payload,{rows:[]});assert.equal(result.body.presets[0].payloads,undefined);
 assert.equal((await invoke(handler,{mode:'audit',include_payload:'1'})).status,400);
 assert.equal((await invoke(handler,{mode:'morning',include_payload:'1'})).status,400);
});
test('Promo audit is bearer-only, bounded, read-only and scope validated',async()=>{
 let calls=0;const h=createHandler({env,refresh:async()=>assert.fail('writer'),promoAudit:async o=>{calls++;assert.equal(o.since,'2026-11-25');return {verified:true,range:{since:o.since,until:'2026-11-30'}};}});
 const query={mode:'audit',preset:'promo_history',type:'promo_formats',currency:'CZK',since:'2026-11-25',include_payload:'1'};
 assert.equal((await invoke(h,query,{})).status,401);assert.equal((await invoke(h,query)).status,200);assert.equal(calls,1);
 assert.equal((await invoke(h,{...query,since:'oops'})).status,400);assert.equal((await invoke(h,{...query,currency:'EUR'})).status,400);
});
test('full-history Promo audit uses bounded gzip without losing history or status',async()=>{
 const data={verified:true,payload:{history:'x'.repeat(5*1024*1024)}},h=createHandler({env,promoAudit:async()=>data});
 let status,body;const headers={},query={mode:'audit',preset:'promo_history',type:'promo_formats',currency:'CZK',include_payload:'1'};
 await h({method:'GET',query,headers:{authorization:'Bearer test-only','accept-encoding':'gzip'}},{setHeader(k,v){headers[k]=v;},status(s){status=s;return this;},json(b){body=b;},end(b){body=b;}});
 assert.equal(status,200);assert.equal(headers['Content-Encoding'],'gzip');assert.equal(JSON.parse(require('node:zlib').gunzipSync(body)).payload.history,data.payload.history);
 assert.equal((await invoke(h,query)).status,413);
});
test('status reads only morning intent, work and leases for the requested preset',async()=>{
 const runtime=require('../lib/glv-mad-v2-isolated.cjs');
 const {ACCOUNTS:[tuc,tglv]}=require('../lib/glv-mad-v2.cjs');
 const storage=require('../lib/glv-mad-v2-storage.cjs');
 const through=runtime.target('morning',new Date()),range=runtime.rangeFor('last_7d',through),key=runtime.PREFIX;
 const prepared={schema_version:1,creator_ad_version:1,complete:true,isolated_account_id:tuc.id,type:'daily',range,generated_at:new Date().toISOString(),refresh_through:through,refresh_mode:'morning',intent_id:'private-intent',complete_through:through,partial:false,accounts:[{...tuc,rows:[],reach:[]}],fx:{}};
 const seen=[];
 const h=createHandler({env,refresh:async()=>assert.fail('writer'),audit:async()=>assert.fail('consumer audit'),fetcher:async (url,init)=>{
  assert.equal(url,'https://redis.test');const [cmd,k]=JSON.parse(init.body);seen.push([cmd,k]);
  assert.ok(['GET','PTTL'].includes(cmd));
  let value=null;if(k===key+`intent:${tuc.id}:morning`)value=storage.encode({id:'private-intent',through,status:'pending'});
  if(k===key+`work:${tuc.id}:morning:last_7d:daily`)value=storage.encode(prepared);
  if(k===key+`work:${tuc.id}:morning:last_7d:aggregate`)value=storage.encode({...prepared,type:'aggregate',intent_id:'wrong-intent'});
  if(cmd==='PTTL')value=k===key+`lease:${tglv.id}`?4400:-2;
  return new Response(JSON.stringify({result:value}));
 }});
 const query={mode:'status',preset:'last_7d',account:'TUC'};
 assert.equal((await invoke(h,query,{})).status,401);
 assert.equal((await invoke(h,{...query,include_payload:'1'})).status,400);
 assert.equal((await invoke(h,{...query,account:'other'})).status,400);
 assert.equal(seen.length,0);
 const result=await invoke(h,query);
 assert.equal(result.status,200);assert.equal(result.body.read_only,true);
 assert.equal(result.body.intent,'pending');assert.deepEqual(result.body.leases,{TUC:-2,TGLV:4400,publication:-2});
 assert.deepEqual(result.body.work,{daily:'ready',aggregate:'incompatible',ads:'missing'});
 assert.doesNotMatch(JSON.stringify(result.body),/private-intent|rows|redis-test/);
 assert.equal(seen.length,7);
});

test('two V2 scheduled paths separate morning and LA-completion passes',()=>{
 const config=require('../vercel.json'),jobs=config.crons.filter(j=>j.path.startsWith('/api/glv-meta-ads-v2/cron'));
 assert.equal(jobs.length,2);assert.ok(jobs.some(j=>j.path==='/api/glv-meta-ads-v2/cron?mode=morning'));assert.ok(jobs.some(j=>j.path==='/api/glv-meta-ads-v2/cron?mode=late'));
 assert.equal(config.functions['api/glv-meta-ads-v2/cron.js'].maxDuration,300);
 assert.ok(config.crons.some(j=>j.path==='/api/glv-meta-ads/cron'));
});
