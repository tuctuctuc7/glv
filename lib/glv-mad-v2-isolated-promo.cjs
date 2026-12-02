'use strict';
// Promo remains the established TUC/CZSK product, not invented TGLV history.
const runtime=require('./glv-mad-v2-isolated.cjs'),v2=require('./glv-mad-v2.cjs'),cache=require('./glv-mad-v2-cache.cjs'),format=require('./glv-promo-format.cjs'),converter=require('./glv-mad-v2-promo.cjs'),publication=require('./glv-history-publication.cjs');
const KEY=runtime.PREFIX+'promo';
function validate(p){const s=p.daily.snapshot;for(const t of publication.TYPES)if(p[t].generation_id!==publication.digest(s))throw Error('Invalid Promo generation');converter.renderPromo(s,'USD');converter.renderPromo(s,'CZK');if(!require('../public/glv-meta-ads/promo-format.js').validConceptPayload(s.payload))throw Error('Incomplete Promo concepts');}
const read=readValue=>publication.readBundle({key:KEY,read:readValue,validate});
async function refreshNative({redis,through,now=new Date(),deadline=Date.now()+120000,token,fetcher=fetch}){
 const native=require('./glv-promo-native-cache.cjs'),value=runtime.readValue(redis);
 let stage='history_read';
 try{
  const prior=(await read(value))?.daily.snapshot;if(!prior)throw native.failure('historical_coverage');
  if(prior.payload.range.until>through)return prior;
  const pull=native.pullRange(prior,through);let selected,selectedPreset;
  stage='native_read';
  for(const preset of ['last_30d','last_90d','last_14d','last_7d','this_month','last_month']){
   if(Date.now()>=deadline-3000)throw native.failure('native_budget');
   const b=await publication.readBundle({key:runtime.accountKey(native.ACCOUNT,preset),read:value,validate:runtime.validateNative});
   if(b&&b.daily.range.since<=pull.since&&b.daily.range.until>=through&&b.daily.complete_through>=through&&b.ads.complete_through>=through&&!b.daily.partial&&!b.ads.partial){selected=b;selectedPreset=preset;break;}
  }
  if(!selected)throw native.failure('native_coverage');
  if(prior.payload.native_cache?.source_generation_id===selected.daily.generation_id&&prior.payload.range.until===through&&prior.payload.native_cache.metadata_complete&&+now-Date.parse(prior.payload.native_cache.metadata_checked_at)<86400000)return prior;
  stage='composition';let snapshot=native.compose({prior,bundle:selected,through,now});snapshot.payload.native_cache.source_preset=selectedPreset;
  stage='metadata';snapshot=await require('./glv-promo-metadata.cjs').enrich({snapshot,redis,token,fetcher,now,deadline});
  stage='baseline_backup';const baselineKey=KEY+':cutover-baseline';let baseline=await value(baselineKey);
  if(!baseline){baseline={version:1,sha256:publication.digest(prior),manifest:await value(KEY),snapshot:prior};await cache.publish(redis,baselineKey,baseline);baseline=await value(baselineKey);}
  if(!baseline||baseline.sha256!==publication.digest(baseline.snapshot)||publication.digest(baseline.snapshot.payload.rows.filter(r=>r.date<native.CUTOVER))!==snapshot.payload.native_cache.historical_sha256)throw native.failure('history_conservation');
  const generation_id=publication.digest(snapshot),range=snapshot.payload.range;
  const pieces={daily:{range,generation_id,snapshot},aggregate:{range,generation_id},ads:{range,generation_id}};
  stage='publication';await publication.publishBundle({key:KEY,pieces,validate,read:value,write:(k,v)=>cache.publish(redis,k,v),retire:publication.retireRedis(redis,require('./glv-mad-v2-storage.cjs').decode)});
  stage='readback';const actual=await read(value);if(actual?.daily.generation_id!==generation_id)throw native.failure('readback');return actual.daily.snapshot;
 }catch(error){throw native.failure(['historical_coverage','target_regression','native_coverage','native_metrics','native_identity','payload_validation','history_conservation','native_budget'].includes(error?.promo_stage)?error.promo_stage:stage);}
}
async function refresh({redis,token,through,now=new Date(),deadline=Date.now()+240000,fetcher=fetch,loadFx=v2.loadFixings,fetchPromo=format.fetchPromoFormats}){
 if(through>='2026-11-25')return refreshNative({redis,token,through,now,deadline,fetcher});
 const value=runtime.readValue(redis),range={since:'2026-03-01',until:through};let prior=(await read(value))?.daily.snapshot;
 if(prior?.payload.range.until===through)return prior;
 if(!prior){try{const old=await value(converter.CACHE_KEY);if(old){converter.renderPromo(old,'USD');prior=old;}}catch{}}
 if(!prior){try{const payload=await value(format.CACHE_KEY);if(format.sliceCachedFormats(payload,payload.range,now,{allowStale:true}))prior={payload};}catch{}}
 if(prior?.payload.range.until>through)return prior;
 const pull=format.refreshWindow(prior?.payload,range),transport=cache.boundedTransport(fetcher,deadline);
 const fresh=await fetchPromo(token,pull,transport,{timeoutMs:Math.max(1,Math.floor(deadline-Date.now()-3000))});
 const payload={...fresh,range,rows:[...(prior?.payload.rows||[]).filter(r=>r.date<pull.since),...fresh.rows],source_extractions:[...(prior?.payload.source_extractions|| (prior?[{range:prior.payload.range,generated_at:prior.payload.generated_at}]:[])),{range:pull,generated_at:fresh.generated_at}]};
 const snapshot={payload,fx:await loadFx(range,transport)},generation_id=publication.digest(snapshot);
 const pieces={daily:{range,generation_id,snapshot},aggregate:{range,generation_id},ads:{range,generation_id}};
 await publication.publishBundle({key:KEY,pieces,validate,read:value,write:(k,v)=>cache.publish(redis,k,v),retire:publication.retireRedis(redis,require('./glv-mad-v2-storage.cjs').decode)});
 const actual=await read(value);if(actual.daily.generation_id!==generation_id)throw Error('Promo readback mismatch');return actual.daily.snapshot;
}
async function readRender(value,s,now=new Date()){
 const b=await read(value);if(!b)return null;
 const original=b.daily.snapshot,payload=format.sliceCachedFormats(original.payload,s.range,now,{allowStale:true});if(!payload)return null;
 if(s.type==='promo_concepts'&&!require('../public/glv-meta-ads/promo-format.js').validConceptPayload(payload))throw Error('Incomplete concepts');
 const rendered=converter.renderPromo(original,s.currency,s.account,now);
 // Classify against complete history before narrowing: a duplicated animated
 // source video must not become Video when its original campaign is outside zoom.
 rendered.range=payload.range;rendered.freshness=payload.freshness;
 rendered.rows=rendered.rows.filter(r=>r.date>=payload.range.since&&r.date<=payload.range.until);
 const coverage_complete=payload.range.since===s.range.since&&payload.range.until===s.range.until;
 return {...rendered,generation_id:b.daily.generation_id,date_policy:'account-isolated',requested_range:s.range,cached_range:payload.range,coverage_complete,stale:!coverage_complete,account_coverage:[{account_id:v2.ACCOUNTS[0].id,range:payload.range,complete_through:payload.range.until,partial:false,generated_at:payload.generated_at}],promo_account_scope:'TUC/CZSK only; TGLV is not part of the Promo dataset'};
}
async function audit({redis,now=new Date(),type='promo_formats',currency='CZK',since='2026-03-01',includePayload=false}){
 const value=runtime.readValue(redis),b=await read(value),through=runtime.target('morning',now);
 if(!b)return {verified:false,through,reason:'promo_unavailable'};
 const snapshot=b.daily.snapshot,historical=snapshot.payload.rows.filter(r=>r.date<'2026-11-25');
 const payload=await readRender(value,{type,currency,account:'All',range:{since,until:through}},now);
 const baseline=await value(KEY+':cutover-baseline');
 const sum=rows=>{const out={},days=new Map();for(const row of rows){const date=row.date||row.date_start;if(date<'2026-11-25')continue;const d=out[date]||={spend:0,purchases:0,revenue:0,impressions:0,link_clicks:0,landing_page_views:0,checkouts:0};for(const k of Object.keys(d))d[k]=d[k]===null||row[k]===null?null:d[k]+row[k];if(!days.has(date))days.set(date,[]);days.get(date).push(row);}for(const [date,facts] of days)out[date].impressions=require('../public/glv-meta-ads/promo-format.js').campaignImpressions(facts);return out;};
 const recent=payload?.rows.filter(r=>r.date>='2026-11-25')||[];
 const counts={};for(const row of recent.filter(r=>!r.is_ghost)){counts[row.format]||=new Set();counts[row.format].add(row.ad_id);}
 let source;
 for(const preset of ['last_30d','last_90d','last_14d','last_7d','this_month','last_month']){
  const native=await publication.readBundle({key:runtime.accountKey(v2.ACCOUNTS[0].id,preset),read:value,validate:runtime.validateNative});
  if(!native||native.daily.generation_id!==snapshot.payload.native_cache?.source_generation_id||native.daily.range.since>(snapshot.payload.native_cache?.range?.since||'2026-11-25')||native.daily.range.until<through)continue;
  const rows=native.daily.accounts[0].rows.filter(r=>format.qualifies(r.name)&&r.date_start>=(snapshot.payload.native_cache?.range?.since||'2026-11-25')&&r.date_start<=through).map(r=>({date:r.date_start,spend:Number(r.amount_spent),purchases:Number(r['actions:omni_purchase']),revenue:Number(r['action_values:omni_purchase']),impressions:Number(r.impressions),link_clicks:Number(r['actions:link_click']),landing_page_views:Number(r['actions:landing_page_view']),checkouts:Number(r['actions:initiate_checkout'])}));
  source={preset,generation_id:native.daily.generation_id,range:native.daily.range,complete_through:native.daily.complete_through,native_CZK_daily:sum(rows)};break;
 }
 const baselineVerified=Boolean(baseline&&baseline.sha256===publication.digest(baseline.snapshot)&&publication.digest(baseline.snapshot.payload.rows.filter(r=>r.date<'2026-11-25'))===publication.digest(historical));
 const native=snapshot.payload.native_cache,sourceMatched=Boolean(source&&source.complete_through>=through&&source.generation_id===native?.source_generation_id);
 const actual=sum(snapshot.payload.rows.filter(r=>r.date>=(native?.range?.since||'2026-11-25')&&r.date<=through)),expected=source?.native_CZK_daily||{};
 const totalsMatched=sourceMatched&&[...new Set([...Object.keys(actual),...Object.keys(expected)])].every(day=>['spend','purchases','revenue','impressions','link_clicks','landing_page_views','checkouts'].every(k=>actual[day]?.[k]!==null&&expected[day]?.[k]!==null&&Math.abs((actual[day]?.[k]||0)-(expected[day]?.[k]||0))<1e-6));
 const verified=Boolean(payload?.coverage_complete&&baselineVerified&&native?.version===1&&native.cutover==='2026-11-25'&&native.historical_sha256===publication.digest(historical)&&native.metadata_complete&&sourceMatched&&totalsMatched);
 return {verified,source_matched:sourceMatched,totals_matched:totalsMatched,through,range:snapshot.payload.range,generated_at:snapshot.payload.generated_at,generation_id:b.daily.generation_id,snapshot_sha256:publication.digest(snapshot),historical:{through:'2026-11-24',rows:historical.length,sha256:publication.digest(historical),baseline_verified:baselineVerified},native_cache:snapshot.payload.native_cache,format_ads:Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,v.size])),daily:sum(recent),source,...(includePayload?{payload}:{})};
}
const STAGES=new Set(['account_budget','history_read','historical_coverage','target_regression','native_read','native_coverage','native_metrics','native_identity','payload_validation','history_conservation','native_budget','composition','baseline_backup','publication','readback','metadata']);
const failureStage=error=>STAGES.has(error?.promo_stage)?error.promo_stage:'legacy_source_or_publication';
module.exports={KEY,validate,read,refresh,readRender,failureStage,audit};
