'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const chunks=require('../lib/glv-mad-v2-chunks.cjs');
const source=require('../lib/glv-mad-v2-source.cjs'),v2=require('../lib/glv-mad-v2.cjs');
const account=v2.ACCOUNTS.find(a=>a.label==='TUC');
const range={since:'2026-12-01',until:'2026-12-01'},now=new Date('2026-12-02T12:00:00Z');
// Synthetic reproduction of the confirmed shape, not a captured client row.
const raw=()=>({ad_id:'201',ad_name:'Synthetic carryover',campaign_id:'101',campaign_name:'TUC_101_CZSK_Sales',adset_id:'301',adset_name:'Synthetic set',date_start:range.since,date_stop:range.until,spend:'0',actions:[{action_type:'omni_purchase',value:'2'},{action_type:'lead',value:'1'}],action_values:[{action_type:'omni_purchase',value:'250'}]});
const fx={'2026-12-01':{date:'2026-12-01',czk_per_usd:25,source:'synthetic'}};
function graph(row){return async url=>{
 const u=new URL(url);
 if(u.searchParams.has('ids'))return {ok:true,json:async()=>({'201':{effective_status:'PAUSED'}})};
 if(u.pathname.endsWith('/insights'))return {ok:true,json:async()=>({data:[structuredClone(row)]})};
 assert.ok(u.pathname.endsWith('/act_'+account.id));
 return {ok:true,json:async()=>({account_id:account.id,currency:account.currency,timezone_name:account.timezone,account_status:1})};
};}
test('raw exception remains narrow and campaigns remain strict',()=>{
 for(const spend of ['0',0,'0.00'])assert.equal(chunks.validateRaw([{...raw(),spend}],range).length,1);
 for(const value of [undefined,null,'', ' ',false,true,[],{},'bad',-1,Infinity]){
  assert.throws(()=>chunks.validateRaw([{...raw(),spend:value}],range),/metric/);
  if(value!==undefined)assert.throws(()=>chunks.validateRaw([{...raw(),impressions:value}],range),/metric/);
 }
 assert.throws(()=>chunks.validateRaw([{...raw(),spend:'0.01'}],range),/metric/);
 for(const impressions of ['0',0,'12'])assert.equal(chunks.validateRaw([{...raw(),impressions}],range)[0].impressions,impressions);
 assert.throws(()=>chunks.validateRaw([raw(),raw()],range),/identity/);
 assert.throws(()=>chunks.validateRaw([{...raw(),date_stop:'2026-12-02'}],range),/identity/);
 for(const key of ['actions','action_values','video_p100_watched_actions','video_thruplay_watched_actions']){
  for(const value of ['bad',-1,Infinity])assert.throws(()=>chunks.validateRaw([{...raw(),[key]:[{action_type:'omni_purchase',value}]}],range),/action/);
  assert.throws(()=>chunks.validateRaw([{...raw(),[key]:{}}],range),/action/);
 }
 const campaign={campaign_id:'101',campaign_name:'TUC_101_CZSK_Sales',date_start:range.since,date_stop:range.until,spend:'0',reach:'0'};
 assert.throws(()=>source.validateCampaign(campaign,range),/required metric/);
 assert.throws(()=>source.validateCampaign(campaign,range,true),/required metric/);
});
test('daily-derived aggregates propagate unavailable impressions regardless of row order',()=>{
 const unavailable={id:'201',amount_spent:0,impressions:null,metric_unavailability:{impressions:'omitted_by_meta_zero_spend'},'actions:omni_purchase':2,'action_values:omni_purchase':250,date_start:range.since};
 const observed={id:'201',amount_spent:25,impressions:'100','actions:omni_purchase':1,'action_values:omni_purchase':100,date_start:range.since};
 for(const inputs of [[unavailable,observed],[observed,unavailable]]){
  const [ad]=v2.aggregateRows(inputs.map(r=>v2.convertRow(r,account,'CZK',fx)));
  assert.equal(ad.impressions,null);assert.equal(ad['actions:omni_purchase'],3);assert.equal(ad.amount_spent,25);
  assert.equal(ad.metric_unavailability.impressions,'omitted_by_meta_zero_spend');
 }
});
test('zero-spend omitted impressions survive actual producer and both currency observations without inventing delivery',async()=>{
 const row=raw(),before=structuredClone(row);let saved;
 const snapshot=await source.buildSnapshot({account,type:'ads',range,now,fx,token:'synthetic',fetcher:graph(row),progress:{load:async()=>null,save:async s=>{saved=structuredClone(s);}}});
 assert.deepEqual(row,before);
 assert.equal(Object.hasOwn(saved.chunks[account.id][0].rows[0],'impressions'),false,'raw checkpoint retains omission');
 assert.equal(snapshot.accounts[0].rows[0].impressions,null);
 for(const select of [s=>s.accounts[0].rows[0],s=>s.accounts[0].direct_observation.rows[0]]){
  for(const mutate of [r=>delete r.metric_unavailability,r=>r.amount_spent=1,r=>r.metric_unavailability.impressions='unknown',r=>delete r.impressions]){
   const bad=structuredClone(snapshot);mutate(select(bad));assert.throws(()=>source.renderSnapshot(bad,'CZK'),/metrics/);
  }
 }
 // Completed raw chunks retain the original extraction time on continuation.
 let dailyCalls=0;const fetcher=graph(row);
 const resumed=await source.buildSnapshot({account,type:'ads',range,now:new Date(+now+60000),fx,token:'synthetic',fetcher:async url=>{if(new URL(url).searchParams.has('time_increment'))dailyCalls++;return fetcher(url);},progress:{load:async()=>structuredClone(saved),save:async()=>{}}});
 assert.equal(dailyCalls,0);assert.equal(resumed.accounts[0].rows[0].impressions,null);
 assert.equal(resumed.source_extractions[0].generated_at,now.toISOString());
 assert.deepEqual(snapshot.accounts[0].rows[0].metric_unavailability,{impressions:'omitted_by_meta_zero_spend'});
 for(const currency of ['CZK','USD']){
  const rendered=source.renderSnapshot(JSON.parse(JSON.stringify(snapshot)),currency);
  assert.equal(rendered.rows.length,1);
  const ad=rendered.rows[0];assert.equal(ad.impressions,null);
  assert.equal(ad.metric_unavailability.impressions,'omitted_by_meta_zero_spend');
  assert.equal(Number(ad.amount_spent),0);assert.equal(Number(ad['actions:omni_purchase']),2);assert.equal(Number(ad['actions:lead']),1);
  assert.equal(Number(ad['action_values:omni_purchase']),currency==='CZK'?250:10);
  assert.equal(rendered.daily_rows[0].impressions,null);
 }
});
