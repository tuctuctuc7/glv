'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const {memory}=require('./fixtures/mad-v2-isolated.cjs');
test('post-cutover refresh uses native cache with zero performance calls and permanent verified baseline',async()=>{
 const promo=require('../lib/glv-mad-v2-isolated-promo.cjs'),runtime=require('../lib/glv-mad-v2-isolated.cjs'),pub=require('../lib/glv-history-publication.cjs'),v2=require('../lib/glv-mad-v2.cjs');
 const store=memory(),now=new Date('2026-12-01T09:00:00Z'),range={since:'2026-11-01',until:'2026-11-30'};
 const payload={schema_version:1,funnel_version:1,classification_version:2,inventory_version:2,reconciled:true,range:{since:'2026-03-01',until:'2026-11-24'},generated_at:'2026-11-25T06:00:00Z',rows:[]};
 const snapshot={payload,fx:{}},generation_id=pub.digest(snapshot),write=async(k,v)=>store.data.set(k,JSON.stringify(v));
 await pub.publishBundle({key:promo.KEY,pieces:{daily:{range:payload.range,generation_id,snapshot},aggregate:{range:payload.range,generation_id},ads:{range:payload.range,generation_id}},validate:promo.validate,write,read:runtime.readValue(store.redis)});
 const pieces=Object.fromEntries(pub.TYPES.map(type=>[type,{...require('./fixtures/mad-v2-isolated.cjs').snapshot({account:v2.ACCOUNTS[0],range,type,now}),generation_id:'native',complete_through:range.until,partial:false}]));
 await pub.publishBundle({key:runtime.accountKey(v2.ACCOUNTS[0].id,'last_30d'),pieces,validate:runtime.validateNative,write,read:runtime.readValue(store.redis)});
 let calls=0;const result=await promo.refresh({redis:store.redis,through:range.until,now,fetchPromo:async()=>{calls++;throw Error('No redundant extraction');}}).catch(e=>{assert.fail('Native refresh failed at '+e.promo_stage);});
 assert.equal(calls,0);assert.equal(result.payload.range.until,range.until);assert.equal(result.payload.native_cache.cutover,'2026-11-25');
 const backup=await runtime.readValue(store.redis)(promo.KEY+':cutover-baseline');assert.deepEqual(backup.snapshot,snapshot);assert.equal(backup.sha256,pub.digest(snapshot));
 const again=await promo.refresh({redis:store.redis,through:range.until,now,fetchPromo:async()=>{calls++;throw Error('No redundant extraction');}}).catch(e=>{assert.fail('Native refresh failed at '+e.promo_stage);});assert.deepEqual(again,result);
});
test('isolated Promo retains history, replaces rolling seven days, serves both types',async()=>{
 const promo=require('../lib/glv-mad-v2-isolated-promo.cjs'),store=memory(),now=new Date('2026-11-15T05:00:00Z');let seen;
 const prior={schema_version:1,funnel_version:1,classification_version:2,inventory_version:2,reconciled:true,range:{since:'2026-03-01',until:'2026-11-13'},generated_at:'2026-11-14T12:00:00Z',rows:[]};
 store.data.set(require('../lib/glv-promo-format.cjs').CACHE_KEY,JSON.stringify(prior));
 await promo.refresh({redis:store.redis,token:'x',through:'2026-11-14',now,loadFx:async()=>({}),fetchPromo:async(token,range)=>{seen=range;return {...prior,range,generated_at:now.toISOString()};}});
 assert.deepEqual(seen,{since:'2026-11-08',until:'2026-11-14'});
 for(const type of ['promo_formats','promo_concepts'])for(const account of ['All','TUC','TGLV'])for(const currency of ['USD','CZK']){
  const range={since:'2026-03-01',until:'2026-11-14'},r=await promo.readRender(require('../lib/glv-mad-v2-isolated.cjs').readValue(store.redis),{type,currency,account,range},now);
  assert.equal(r.date_policy,'account-isolated');assert.equal(r.range.until,'2026-11-14');assert.equal(r.coverage_complete,true);
  const validator=require('../public/glv-meta-ads-v2/freshness.js'),expected={range,currency,account,now:+now,history:true,dataset:'tuc-promo'};
  assert.doesNotThrow(()=>validator.validate(r,expected));
  assert.throws(()=>validator.validate({...r,account_coverage:[]},expected),/coverage/);
  if(account==='All')assert.throws(()=>validator.validate(r,{...expected,dataset:'campaigns'}),/coverage/,'ordinary All-account data still requires TGLV');
  if(account==='TGLV')assert.throws(()=>validator.validate({...r,rows:[{account_id:'359758259164738'}]},expected),/scope/,'TGLV-only Promo cannot leak TUC rows');
 }
 assert.equal(store.data.get(require('../lib/glv-promo-format.cjs').CACHE_KEY),JSON.stringify(prior));
});
