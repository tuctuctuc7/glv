const test = require('node:test');
const assert = require('node:assert/strict');
const {fetchPromoFormats, sliceCachedFormats} = require('../lib/glv-promo-format.cjs');
const format = require('../public/glv-meta-ads/promo-format.js');
const concepts = require('../public/glv-meta-ads/promo-concepts.js');

const range = {since:'2026-12-01', until:'2026-12-01'};
const actions = [{action_type:'omni_purchase',value:'2'}, {action_type:'link_click',value:'3'}];
const base = {campaign_id:'c',date_start:range.since,spend:'0',actions,action_values:[{action_type:'omni_purchase',value:'200'}]};
// Synthetic source transport: real producer, pagination and metadata joins; no live requests.
function transport({campaigns=[{...base,impressions:'100'}], ads=[{...base,ad_id:'a',adset_id:'s'}]}={}) {
  const calls=[];
  const fetcher=async raw=>{
    const url=new URL(raw), p=url.searchParams; calls.push({level:p.get('level'),after:p.get('after')});
    let body;
    if(p.get('level')==='campaign')body={data:campaigns};
    else if(p.get('level')==='ad')body=p.has('after')?{data:ads.slice(1)}:{data:ads.slice(0,1),paging:{next:'opaque-next',cursors:{after:'page2'}}};
    else {
      body={};
      for(const id of p.get('ids').split(',')){
        body[id]=id==='c'?{id,name:'TUC_099_CZSK_Sales_Promo_BF'}:id==='s'?{id,name:'Videos',campaign_id:'c'}:{id,name:'PAC999',campaign_id:'c',adset_id:'s',effective_status:'ACTIVE',creative:{video_id:'video-a'}};
      }
    }
    return {ok:true,status:200,json:async()=>structuredClone(body)};
  };
  return {fetcher,calls};
}
async function produce(options) {
  const {fetcher,calls}=transport(options);
  const payload=await fetchPromoFormats('synthetic',range,fetcher);
  assert.ok(calls.some(c=>c.level==='ad'&&c.after==='page2'));
  return JSON.parse(JSON.stringify(payload));
}

test('V1 zero-spend attribution omission survives fetch, cache validation and browser consumers',async()=>{
  const p=await produce();
  assert.equal(format.validPayload(p),true);
  assert.equal(format.validConceptPayload(p),true);
  const ad=p.rows.find(r=>!r.is_ghost), ghost=p.rows.find(r=>r.is_ghost);
  assert.equal(ad.impressions,null);
  assert.deepEqual(ad.metric_unavailability,{impressions:'omitted_by_meta_zero_spend'});
  assert.equal(ad.purchases,2); assert.equal(ad.revenue,200); assert.equal(ad.spend,0);
  assert.equal(ad.ad_id,'a'); assert.equal(ad.format,'Video');
  assert.ok(ad.asset_inventory.assets.some(a=>a.key==='video:video-a'));
  assert.equal(ghost.impressions,null);
  assert.deepEqual(ghost.metric_unavailability,{impressions:'unavailable_child_impressions'});
  assert.equal(ghost.campaign_day_impressions,100);
  assert.equal(ghost.spend,0); assert.equal(ghost.purchases,0); assert.equal(ghost.revenue,0);
  assert.equal(ghost.ad_id,undefined); assert.equal(ghost.asset_inventory,undefined);
  const cached=sliceCachedFormats(p,range,new Date(p.generated_at));
  assert.equal(cached.generated_at,p.generated_at);
  assert.deepEqual(cached.rows.map(r=>r.impressions),[null,null]);
  assert.equal(format.campaignImpressions(cached.rows),100);
  for(const mix of [format.monthlyMix(cached.rows),format.promoMix(cached.rows)]) {
    assert.equal(mix[0].total.impressions,100);
    assert.equal(mix[0].total.purchases,2);
    assert.equal(mix[0].formats.Video.impressions,null);
    assert.equal(mix[0].formats.Ghost.impressions,null);
    assert.equal(mix[0].total.assets,0); // Attribution-only is not observed delivery.
  }
  const groups=concepts.aggregate(cached.rows,['c']);
  assert.equal(groups.find(r=>!r.is_ghost).purchases,2);
  assert.equal(groups.find(r=>!r.is_ghost).ctr,null);
  assert.equal(concepts.total(groups,cached.rows).impressions,100);
  assert.equal(concepts.total(groups,cached.rows).ctr,3);
});

test('absent campaign observation never invents zero Ghost impressions from unknown ad operands',async()=>{
  const p=await produce({campaigns:[]});
  assert.equal(format.validPayload(p),true);
  const ghost=p.rows.find(r=>r.is_ghost);
  assert.equal(ghost.impressions,null);
  assert.equal(ghost.metric_unavailability.impressions,'unavailable_child_impressions');
  assert.equal(ghost.campaign_day_impressions,undefined);
  assert.equal(ghost.purchases,-2); assert.equal(ghost.revenue,-200);
  assert.equal(format.campaignImpressions(p.rows),null);
  assert.equal(format.monthlyMix(p.rows)[0].total.impressions,null);
  assert.equal(concepts.total(concepts.aggregate(p.rows,['c']),p.rows).ctr,null);
});

test('only omitted ad impressions with explicit valid zero spend are allowed',async()=>{
  const invalidAds=[
    {spend:'1'}, {spend:undefined}, {spend:null}, {spend:''}, {spend:false}, {spend:'bad'}, {spend:-1},
    {impressions:null}, {impressions:''}, {impressions:false}, {impressions:'bad'}, {impressions:-1},
    {actions:null}, {action_values:null}, {actions:[{action_type:'omni_purchase',value:'bad'}]},
    {actions:[...actions,actions[0]]},
  ];
  for(const change of invalidAds) {
    const {fetcher}=transport({ads:[{...base,ad_id:'a',adset_id:'s',...change}]});
    await assert.rejects(fetchPromoFormats('synthetic',range,fetcher),/Invalid Promo/);
  }
  for(const change of [{impressions:undefined},{impressions:null},{impressions:''},{spend:undefined},{spend:null},{spend:''},{actions:null}]) {
    const {fetcher}=transport({campaigns:[{...base,impressions:'100',...change}]});
    await assert.rejects(fetchPromoFormats('synthetic',range,fetcher),/Invalid Promo/);
  }
});

test('observed zero remains numeric and zero campaign authority does not become unknown',async()=>{
  for(const spend of ['0',0,'0.00']) {
    const campaigns=[{...base,impressions:'0'}];
    const known=await produce({campaigns,ads:[{...base,spend,ad_id:'a',adset_id:'s',impressions:'0'}]});
    assert.equal(known.rows.length,1);
    assert.equal(known.rows[0].impressions,0);
    assert.equal(known.rows[0].metric_unavailability,undefined);
    assert.equal(format.campaignImpressions(known.rows),0);
    const unknown=await produce({campaigns,ads:[{...base,spend,ad_id:'a',adset_id:'s'}]});
    assert.equal(format.validPayload(unknown),true);
    assert.equal(unknown.rows.find(r=>r.is_ghost).campaign_day_impressions,0);
    assert.equal(unknown.rows.find(r=>r.is_ghost).impressions,null);
    assert.equal(format.campaignImpressions(unknown.rows),0);
  }
});

test('mixed observed and unknown ads preserve signed monetary reconciliation in either page order',async()=>{
  const ads=[{...base,ad_id:'a',adset_id:'s'}, {...base,ad_id:'b',adset_id:'s',spend:'20',impressions:'150'}];
  for(const ordered of [ads,[...ads].reverse()]) {
    const p=await produce({ads:ordered,campaigns:[{...base,spend:'10',impressions:'100'}]});
    assert.equal(format.validConceptPayload(p),true);
    const ghost=p.rows.find(r=>r.is_ghost);
    assert.equal(ghost.impressions,null); // Not -50 from the incomplete child sum.
    assert.equal(ghost.campaign_day_impressions,100);
    assert.equal(ghost.spend,-10); assert.equal(ghost.revenue,-200); assert.equal(ghost.purchases,-2);
    const totals=concepts.total(concepts.aggregate(p.rows,['c']),p.rows);
    assert.equal(totals.spend,10); assert.equal(totals.revenue,200); assert.equal(totals.purchases,2);
    assert.equal(totals.impressions,100); assert.equal(totals.ctr,3);
    assert.equal(format.monthlyMix(p.rows)[0].formats.Video.impressions,null);
    assert.equal(format.monthlyMix(p.rows)[0].total.assets,1);
  }
});

test('browser validation rejects invented provenance and positive-spend unknowns',async()=>{
  const p=await produce();
  for(const change of [{spend:1},{metric_unavailability:{}},{impressions:undefined}]) {
    const bad=structuredClone(p); Object.assign(bad.rows.find(r=>!r.is_ghost),change);
    assert.equal(format.validPayload(bad),false);
  }
  const bad=structuredClone(p);
  delete bad.rows.find(r=>r.is_ghost).metric_unavailability;
  assert.equal(format.validPayload(bad),false);
});
