'use strict';
// Promo performance after the approved boundary comes ONLY from this version's
// validated TUC native daily publications. No Graph or cross-version reads.
const format=require('./glv-promo-format.cjs'),pub=require('./glv-history-publication.cjs');
const v2=require('./glv-mad-v2.cjs'),assets=require('./glv-promo-assets.cjs');
const CUTOVER='2026-11-25',ACCOUNT=v2.ACCOUNTS[0].id;
const METRICS={spend:'amount_spent',purchases:'actions:omni_purchase',revenue:'action_values:omni_purchase',impressions:'impressions',link_clicks:'actions:link_click',landing_page_views:'actions:landing_page_view',checkouts:'actions:initiate_checkout'};
function failure(stage){return Object.assign(Error('Promo native publication unavailable'),{promo_stage:stage});}
function pullRange(prior,through){
 const correction=v2.shift(through,-6),next=v2.shift(prior.payload.range.until,1);
 return {since:[CUTOVER,correction<next?correction:next].sort().at(-1),until:through};
}
function compose({prior,bundle,through,now=new Date()}){
 if(!format.sliceCachedFormats(prior?.payload,prior?.payload?.range,now,{allowStale:true})||prior.payload.range.since!=='2026-03-01'||prior.payload.range.until<v2.shift(CUTOVER,-1))throw failure('historical_coverage');
 const range=pullRange(prior,through);
 if(prior.payload.range.until>through)throw failure('target_regression');
 for(const type of ['daily','ads']){
  const s=bundle?.[type];
  if(!s||s.type!==type||s.complete!==true||s.isolated_account_id!==ACCOUNT||s.accounts?.length!==1||s.accounts[0].id!==ACCOUNT||s.accounts[0].currency!=='CZK'||s.range.since>range.since||s.range.until<through||s.complete_through<through||s.partial||!s.generation_id||s.generation_id!==bundle.daily.generation_id||!Number.isFinite(Date.parse(s.generated_at))||Date.parse(s.generated_at)>+now+60000)throw failure('native_coverage');
 }
 const metrics=(row,ad=false)=>Object.fromEntries(Object.entries(METRICS).map(([key,field])=>{
  const n=row[field];
  if(ad&&key==='impressions'&&n===null&&['number','string'].includes(typeof row.amount_spent)&&String(row.amount_spent).trim()!==''&&Number(row.amount_spent)===0&&row.metric_unavailability?.impressions==='omitted_by_meta_zero_spend')return [key,null];
  if(!['number','string'].includes(typeof n)||String(n).trim()===''||!Number.isFinite(Number(n))||Number(n)<0)throw failure('native_metrics');return [key,Number(n)];
 }));
 const within=r=>r.date_start>=range.since&&r.date_start<=range.until;
 const historical=prior.payload.rows.filter(r=>r.date<CUTOVER);
 const inventories=new Map(prior.payload.rows.filter(r=>!r.is_ghost&&r.asset_inventory).map(r=>[r.ad_id,r.asset_inventory]));
 const campaignRows=bundle.daily.accounts[0].rows.filter(within),ads=bundle.ads.accounts[0].rows.filter(within);
 const campaigns=new Map(),seenCampaigns=new Set(),seenAds=new Set(),rows=[],totals=new Map();
 for(const r of campaignRows){
  v2.assertRowOwnership(r,v2.ACCOUNTS[0]);
  if(!r.id||!format.qualifies(r.name))continue;
  if(r.date_stop!==r.date_start||seenCampaigns.has(r.id+'|'+r.date_start))throw failure('native_identity');
  seenCampaigns.add(r.id+'|'+r.date_start);campaigns.set(r.id,r.name);metrics(r);
 }
 // Include carryover-only ad campaigns; never invent their campaign totals.
 for(const r of ads){v2.assertRowOwnership(r,v2.ACCOUNTS[0]);if(format.qualifies(r.campaign_name)&&!campaigns.has(r.campaign_id))campaigns.set(r.campaign_id,r.campaign_name);}
 for(const r of ads){
  if(!campaigns.has(r.campaign_id))continue;
  if(![r.id,r.name,r.adset_id,r.adset_name,r.campaign_id].every(x=>typeof x==='string'&&x)||r.date_stop!==r.date_start||seenAds.has(r.id+'|'+r.date_start))throw failure('native_identity');
  seenAds.add(r.id+'|'+r.date_start);
  const row={ad_id:r.id,ad_name:r.name,adset_id:r.adset_id,adset_name:r.adset_name,campaign_id:r.campaign_id,campaign_name:campaigns.get(r.campaign_id),date:r.date_start,...format.classifyFormat({name:r.name,campaign_id:r.campaign_id},{name:r.adset_name}),...metrics(r,true),...(r.impressions===null?{metric_unavailability:{impressions:'omitted_by_meta_zero_spend'}}:{}),asset_inventory:inventories.get(r.id)||assets.parseCreative(null,ACCOUNT)};
  rows.push(row);const key=row.campaign_id+'|'+row.date,total=totals.get(key)||Object.fromEntries(Object.keys(METRICS).map(k=>[k,0]));for(const k of Object.keys(METRICS))total[k]=total[k]===null||row[k]===null?null:total[k]+row[k];totals.set(key,total);
 }
 const ghost=(campaign_id,date,expected)=>{
  const key=campaign_id+'|'+date,actual=totals.get(key)||{};
  const residual=Object.fromEntries(Object.keys(METRICS).map(k=>[k,actual[k]===null?null:(expected[k]||0)-(actual[k]||0)]));
  if(Object.values(residual).some(n=>n===null||Math.abs(n)>1e-9))rows.push({is_ghost:true,label:'Ghost creative — pending Meta reconciliation',campaign_id,campaign_name:campaigns.get(campaign_id),date,format:'Ghost',reason:'campaign_day_residual',...residual,...(residual.impressions===null?{metric_unavailability:{impressions:'unavailable_child_impressions'},...(Number.isFinite(expected.impressions)?{campaign_day_impressions:expected.impressions}:{})}:{})});totals.delete(key);
 };
 for(const r of campaignRows)if(campaigns.has(r.id))ghost(r.id,r.date_start,metrics(r));
 for(const key of [...totals.keys()]){const [id,date]=key.split('|');ghost(id,date,{});}
 const generated_at=[bundle.daily.generated_at,bundle.ads.generated_at].sort()[0];
 const payload={...prior.payload,range:{since:prior.payload.range.since,until:through},generated_at,rows:[...prior.payload.rows.filter(r=>r.date<range.since),...rows],source_extractions:[...(prior.payload.source_extractions||[{range:prior.payload.range,generated_at:prior.payload.generated_at}]),{range,generated_at,basis:'validated_v2_TUC_native_ad_day',generation_id:bundle.daily.generation_id,source_extractions:{daily:bundle.daily.source_extractions||[],ads:bundle.ads.source_extractions||[]}}],native_cache:{version:1,cutover:CUTOVER,range,source_generation_id:bundle.daily.generation_id,historical_sha256:pub.digest(historical),historical_rows:historical.length,inventory_basis:'retained_metadata_or_explicit_unavailable; no asset performance extraction'}};
 if(!require('../public/glv-meta-ads/promo-format.js').validConceptPayload(payload))throw failure('payload_validation');
 return {payload,fx:{...prior.fx,...Object.fromEntries(Object.entries(bundle.daily.fx).filter(([date])=>date>=CUTOVER||!prior.fx?.[date]))}};
}
module.exports={CUTOVER,ACCOUNT,compose,pullRange,failure};
