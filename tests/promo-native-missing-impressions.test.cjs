'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {compose}=require('../lib/glv-promo-native-cache.cjs');
const format=require('../public/glv-meta-ads/promo-format.js'),concepts=require('../public/glv-meta-ads/promo-concepts.js');
const account=require('../lib/glv-mad-v2.cjs').ACCOUNTS[0];
function fixture(){
 const range={since:'2026-11-25',until:'2026-12-01'},now=new Date('2026-12-02T06:00:00Z');
 const prior={payload:{schema_version:1,funnel_version:1,classification_version:2,inventory_version:2,reconciled:true,range:{since:'2026-03-01',until:'2026-11-24'},generated_at:'2026-11-25T06:00:00Z',rows:[]},fx:{}};
 const base={id:'1',name:'PAC480 V3',campaign_id:'3',campaign_name:'TUC_040_CZSK_Promo_Test',adset_id:'2',adset_name:'Videos',date_start:range.until,date_stop:range.until,amount_spent:0,impressions:null,metric_unavailability:{impressions:'omitted_by_meta_zero_spend'},'actions:link_click':2,'actions:landing_page_view':1,'actions:omni_purchase':2,'actions:initiate_checkout':1,'action_values:omni_purchase':50};
 const snapshot=(type,rows)=>({type,range,complete:true,complete_through:range.until,isolated_account_id:account.id,generation_id:'test',generated_at:now.toISOString(),accounts:[{...account,rows}],fx:{}});
 const observed={...base,id:'4',amount_spent:20,impressions:100};delete observed.metric_unavailability;
 const campaign={...observed,id:'3',name:base.campaign_name,amount_spent:18,impressions:150,'actions:omni_purchase':3,'action_values:omni_purchase':90};
 return {prior,now,through:range.until,bundle:{ads:snapshot('ads',[base,observed]),daily:snapshot('daily',[campaign])}};
}
test('actual Promo composer retains conversions, signed Ghosts and unavailable impressions through browser reducers',()=>{
 const f=fixture(),before=structuredClone(f),payload=compose(f).payload;
 assert.deepEqual(f,before);assert.equal(format.validConceptPayload(payload),true);
 const real=payload.rows.find(r=>r.ad_id==='1'),ghost=payload.rows.find(r=>r.is_ghost);
 assert.equal(real.impressions,null);assert.equal(real.metric_unavailability.impressions,'omitted_by_meta_zero_spend');
 assert.equal(ghost.impressions,null);assert.equal(ghost.metric_unavailability.impressions,'unavailable_child_impressions');
 assert.equal(ghost.spend,-2);assert.equal(ghost.purchases,-1);assert.equal(ghost.revenue,-10);
 const total=concepts.total(payload.rows);assert.equal(total.spend,18);assert.equal(total.purchases,3);assert.equal(total.revenue,90);assert.equal(total.impressions,150);assert.equal(total.ctr,2/150*100);assert.equal(ghost.campaign_day_impressions,150);
 const group=concepts.aggregate(payload.rows,['3']).find(r=>!r.is_ghost);assert.equal(group.impressions,null);assert.equal(group.ctr,null);assert.equal(group.purchases,4);
 assert.equal(format.promoMix(payload.rows)[0].formats.Video.impressions,null);
 assert.equal(format.monthlyMix(payload.rows)[0].total.impressions,150);
 for(const mutate of [p=>p.rows=p.rows.filter(r=>r.ad_id!=='1'),p=>p.rows.find(r=>r.is_ghost).campaign_day_impressions=-1,p=>p.rows.find(r=>r.ad_id==='1').campaign_day_impressions=150]){const bad=structuredClone(payload);mutate(bad);assert.equal(format.validConceptPayload(bad),false);}
 for(const mutate of [r=>delete r.metric_unavailability,r=>r.spend=1,r=>r.metric_unavailability.impressions='unknown',r=>delete r.impressions,r=>r.purchases=null]){
  const bad=structuredClone(payload);mutate(bad.rows.find(r=>r.ad_id==='1'));assert.equal(format.validConceptPayload(bad),false);
 }
});
test('actual immutable Promo reader retains authority and unknown operands in both currencies; audit uses parent totals',async()=>{
 const f=fixture(),snapshot=compose(f),pub=require('../lib/glv-history-publication.cjs'),promo=require('../lib/glv-mad-v2-isolated-promo.cjs');
 snapshot.fx={'2026-12-01':{date:'2026-12-01',czk_per_usd:25}};
 const values=new Map(),generation_id=pub.digest(snapshot),range=snapshot.payload.range;
 await pub.publishBundle({key:promo.KEY,pieces:{daily:{snapshot,range,generation_id},aggregate:{range,generation_id},ads:{range,generation_id}},validate:promo.validate,write:async(k,v)=>values.set(k,v)});
 for(const currency of ['CZK','USD']){
  const payload=await promo.readRender(async k=>values.get(k),{type:'promo_concepts',currency,account:'TUC',range},f.now);
  const row=payload.rows.find(r=>r.source_ad_id==='1');assert.equal(row.impressions,null);assert.equal(row.purchases,2);
  const totals=concepts.total(concepts.aggregate(payload.rows,[payload.rows[0].campaign_id]),payload.rows);
  assert.equal(totals.impressions,150);assert.ok(Math.abs(totals.spend-(currency==='CZK'?18:18/25))<1e-9);
 }
 const result=await promo.audit({redis:async(cmd,k)=>({result:values.has(k)?JSON.stringify(values.get(k)):null}),now:f.now});
 assert.equal(result.daily['2026-12-01'].impressions,150);assert.equal(result.daily['2026-12-01'].purchases,3);
 assert.equal(result.verified,false,'without native manifest and baseline, publication must not certify freshness');
});
test('native Promo audit never certifies unavailable impressions as an observed zero',async()=>{
 const f=fixture(),pub=require('../lib/glv-history-publication.cjs'),promo=require('../lib/glv-mad-v2-isolated-promo.cjs'),runtime=require('../lib/glv-mad-v2-isolated.cjs');
 f.bundle.daily.accounts[0].rows[0].impressions=0;
 const snapshot=compose(f),fx={'2026-12-01':{date:'2026-12-01',czk_per_usd:25}};
 snapshot.fx=fx;snapshot.payload.native_cache.metadata_complete=true;
 const values=new Map(),write=async(k,v)=>values.set(k,v);
 for(const s of Object.values(f.bundle)){s.schema_version=1;s.fx=fx;s.accounts[0].reach=[];s.accounts[0].rows.forEach(r=>r.reach=10);}
 const pieces={...f.bundle,aggregate:{...structuredClone(f.bundle.daily),type:'aggregate'}};
 await pub.publishBundle({key:runtime.accountKey(account.id,'last_30d'),pieces,validate:runtime.validateNative,write});
 values.set(promo.KEY+':cutover-baseline',{snapshot:f.prior,sha256:pub.digest(f.prior)});
 const publish=async()=>{const generation_id=pub.digest(snapshot),range=snapshot.payload.range;await pub.publishBundle({key:promo.KEY,pieces:{daily:{snapshot,range,generation_id},aggregate:{range,generation_id},ads:{range,generation_id}},validate:promo.validate,write});};
 const audit=()=>promo.audit({redis:async(cmd,k)=>({result:values.has(k)?JSON.stringify(values.get(k)):null}),now:f.now});
 await publish();assert.equal((await audit()).verified,true);
 delete snapshot.payload.rows.find(r=>r.is_ghost).campaign_day_impressions;
 await publish();const result=await audit();assert.equal(result.totals_matched,false);assert.equal(result.verified,false);
});
test('native Promo missing-impression exception does not weaken observed or campaign metrics',()=>{
 for(const mutate of [f=>delete f.bundle.ads.accounts[0].rows[0].metric_unavailability,f=>f.bundle.ads.accounts[0].rows[0].amount_spent=1,f=>f.bundle.ads.accounts[0].rows[0].impressions='',f=>f.bundle.ads.accounts[0].rows[0]['actions:link_click']=null,f=>f.bundle.daily.accounts[0].rows[0].impressions=null]){
  const f=fixture();mutate(f);assert.throws(()=>compose(f),e=>e.promo_stage==='native_metrics');
 }
});
