'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const runtime=require('../lib/glv-mad-v2-isolated.cjs'),pub=require('../lib/glv-history-publication.cjs');
const {memory,snapshot}=require('./fixtures/mad-v2-isolated.cjs');
const account=require('../lib/glv-mad-v2.cjs').ACCOUNTS[0];
const range={since:'2026-11-01',until:'2026-11-30'},now=new Date('2026-12-01T10:00:00Z');
const inventory=require('../lib/glv-promo-assets.cjs').parseCreative(null,account.id);
const historical={ad_id:'1',ad_name:'PAC480 V3 no-CTA',adset_id:'2',adset_name:'Videos',campaign_id:'3',campaign_name:'TUC_040_CZSK_Promo_Test',date:'2026-11-24',format:'Video',reason:'current_adset_label',spend:3,purchases:1,revenue:10,impressions:100,link_clicks:4,landing_page_views:3,checkouts:2,asset_inventory:inventory};
const prior={payload:{schema_version:1,funnel_version:1,classification_version:2,inventory_version:2,reconciled:true,range:{since:'2026-03-01',until:'2026-11-24'},generated_at:'2026-11-25T06:00:00Z',rows:[historical]},fx:{}};
function facts(type){return {...snapshot({account,range,type,now}),partial:false,complete_through:range.until,generation_id:'native',accounts:[{...account,rows:[{id:type==='ads'?'1':'3',name:type==='ads'?'PAC480 V3 no-CTA':historical.campaign_name,campaign_id:'3',campaign_name:historical.campaign_name,adset_id:'2',adset_name:'Videos',date_start:'2026-11-25',date_stop:'2026-11-25',amount_spent:type==='ads'?20:22,impressions:200,reach:100,'actions:link_click':8,'actions:landing_page_view':6,'actions:omni_purchase':2,'actions:initiate_checkout':4,'action_values:omni_purchase':50}],reach:[]}],fx:{}};}
const bundle=()=>({daily:facts('daily'),aggregate:facts('aggregate'),ads:facts('ads')});
test('native Promo splice preserves pre-cutoff facts and signed campaign reconciliation without extraction',()=>{
 const compose=require('../lib/glv-promo-native-cache.cjs').compose;
 const result=compose({prior,bundle:bundle(),through:range.until,now});
 assert.deepEqual(result.payload.rows.filter(r=>r.date<'2026-11-25'),[historical]);
 assert.equal(result.payload.rows.filter(r=>r.date==='2026-11-25').reduce((s,r)=>s+r.spend,0),22);
 assert.equal(result.payload.rows.find(r=>r.is_ghost).spend,2);
 assert.equal(result.payload.range.until,'2026-11-30');
 assert.equal(result.payload.native_cache.range.since,'2026-11-25');
 assert.equal(result.payload.native_cache.historical_sha256,pub.digest([historical]));
 assert.deepEqual(prior.payload.rows,[historical]);
});
test('incomplete native coverage, foreign ownership and missing operands fail closed',()=>{
 const {compose}=require('../lib/glv-promo-native-cache.cjs');
 for(const mutate of [b=>b.ads.complete_through='2026-11-29',b=>b.ads.accounts[0].id='foreign',b=>delete b.ads.accounts[0].rows[0]['actions:landing_page_view'],b=>b.ads.accounts[0].rows.push({...b.ads.accounts[0].rows[0]})]){const b=bundle();mutate(b);assert.throws(()=>compose({prior,bundle:b,through:range.until,now}));}
});
test('repeated correction replaces ad/day without duplication and preserves historical digest',()=>{
 const {compose}=require('../lib/glv-promo-native-cache.cjs');const b=bundle();
 const first=compose({prior,bundle:b,through:range.until,now});b.ads.accounts[0].rows[0].amount_spent=19;
 const second=compose({prior:first,bundle:b,through:range.until,now});
 assert.equal(second.payload.rows.length,first.payload.rows.length);assert.equal(second.payload.native_cache.historical_sha256,first.payload.native_cache.historical_sha256);
 assert.equal(second.payload.rows.find(r=>r.is_ghost).spend,3);
});
