'use strict';
const v2=require('./glv-mad-v2.cjs'),runtime=require('./glv-mad-v2-isolated.cjs'),source=require('./glv-mad-v2-source.cjs');
const FIELDS=['ad_index','date','spend','revenue','purchases','impressions','clicks','lpv'];
function scope(query={},now=new Date()) {
 const {currency='CZK',account='All',since,until}=query;
 if(Object.keys(query).some(k=>!['currency','account','since','until'].includes(k))||!['USD','CZK'].includes(currency)||!['All','TUC','TGLV'].includes(account)||(since===undefined)!==(until===undefined))throw Error('Invalid scope');
 const through=runtime.target('morning',now),range=since===undefined?runtime.rangeFor('last_90d',through):{since,until};
 if(!v2.validDate(range.since)||!v2.validDate(range.until)||range.since>range.until||range.until>through||Date.parse(range.until)-Date.parse(range.since)>89*86400000)throw Error('Invalid range');
 return {currency,account,range,through,now:+now,explicit:since!==undefined};
}
function validateCoverage(p){
 const seen=new Set();
 for(const c of p.account_coverage){
  if(!v2.ACCOUNTS.some(a=>a.id===c.account_id)||seen.has(c.account_id))throw Error('Invalid account coverage');seen.add(c.account_id);
  const n=p.account_bundles[c.account_id];
  if(!n){if(!c.missing||c.range!=null||c.complete_through!=null)throw Error('Contradicted missing coverage');continue;}
  if(c.missing||!c.range||c.range.since!==n.range.since||c.range.until!==n.range.until||!v2.validDate(c.complete_through)||c.complete_through>n.range.until||(n.complete_through!==undefined&&c.complete_through!==n.complete_through)||(n.partial!==undefined&&c.partial!==n.partial))throw Error('Contradicted native coverage');
 }
 if(Object.keys(p.account_bundles).some(id=>!seen.has(id)))throw Error('Missing native coverage');
}
function validateTimestamp(value,now){if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||!Number.isFinite(now)||Date.parse(value)>now)throw Error('Invalid extraction timestamp');}
function render(pieces,s){
 for(const p of Object.values(pieces)){
  validateCoverage(p);
  if(p.generated_at!==undefined)validateTimestamp(p.generated_at,s.now);
  for(const c of p.account_coverage)if(c.generated_at!=null)validateTimestamp(c.generated_at,s.now);
  for(const n of Object.values(p.account_bundles)){
   validateTimestamp(n.generated_at,s.now);
   for(const e of n.source_extractions||[])validateTimestamp(e.generated_at,s.now);
  }
 }
 const p=pieces.ads,ads=[],facts=[],source_extractions=[],times=[],indices=new Map(),seen=new Set();
 for(const account of v2.ACCOUNTS.filter(a=>s.account==='All'||s.account===a.label)){
  const native=p.account_bundles[account.id];if(!native)continue;
  const rendered=source.renderSnapshot(native,s.currency,s.account);
  if(native.range.until>s.through||Date.parse(native.range.until)-Date.parse(native.range.since)>89*86400000)throw Error('Invalid retained date range');
  if(!Number.isFinite(Date.parse(rendered.generated_at)))throw Error('Invalid extraction timestamp');
  for(const row of rendered.daily_rows){
   const id=row.source_ad_id??row.source_id,key=`${row.account_id}:${id}:${row.date_start}`;
   if(row.ad_id===''||!/^\d+$/.test(id)||row.date_start!==row.date_stop||seen.has(key))throw Error('Invalid daily ad identity');seen.add(key);
   for(const k of ['amount_spent','action_values:omni_purchase','actions:omni_purchase','impressions','clicks','actions:landing_page_view']){
    if(row[k]==null)continue;
    if(!['number','string'].includes(typeof row[k])||String(row[k]).trim()===''||!Number.isFinite(Number(row[k]))||Number(row[k])<0)throw Error('Invalid daily metric');
   }
  }
  times.push(rendered.generated_at);source_extractions.push(...(rendered.source_extractions||[]));
  for(const row of rendered.daily_rows){
   if((s.explicit&&row.date_start<s.range.since)||row.date_start>s.range.until)continue;
   const metadata={account_id:row.account_id,account_label:row.account_label,ad_id:row.source_ad_id||row.source_id,ad_name:row.name,adset_id:row.source_adset_id||null,adset_name:row.adset_name||null,campaign_id:row.source_campaign_id||null,campaign_name:row.campaign_name||null,market:row.market};
   const key=JSON.stringify(metadata);if(!indices.has(key)){indices.set(key,ads.length);ads.push(metadata);}
   facts.push([indices.get(key),row.date_start,...['amount_spent','action_values:omni_purchase','actions:omni_purchase','impressions','clicks','actions:landing_page_view'].map(k=>row[k]==null?null:Number(row[k]))]);
  }
 }
 const dates=facts.map(r=>r[1]).sort(),actual_range=dates.length?{since:dates[0],until:dates[dates.length-1]}:null;
 const coverage_complete=v2.ACCOUNTS.filter(a=>s.account==='All'||s.account===a.label).every(a=>{const c=p.account_coverage.find(c=>c.account_id===a.id),n=p.account_bundles[a.id];return Boolean(n&&n.complete===true&&c&&!c.missing&&n.range.since<=s.range.since&&n.range.until>=s.range.until&&v2.validDate(n.complete_through)&&n.complete_through>=s.range.until&&c.complete_through>=s.range.until);});
 const missingClicks=facts.filter(r=>r[6]===null).length;
 const warnings=['Actual range is the observed date envelope, not a guarantee of account/date coverage. Missing observations are never zero-filled.'];
 if(!coverage_complete)warnings.push('Requested account/date coverage is partial or missing; retained source timestamps are unchanged.');
 if(missingClicks)warnings.push('All-clicks unavailable for some daily facts; link clicks are never substituted.');
 const accounts=v2.ACCOUNTS.filter(a=>s.account==='All'||s.account===a.label);
 const observation_provenance=accounts.map(a=>({account_id:a.id,native_currency:a.currency,timezone:a.timezone,nonmonetary_basis:'native_daily',monetary_basis:'observed_daily_CNB',observed_dates:[...new Set(facts.filter(f=>ads[f[0]].account_id===a.id).map(f=>f[1]))].sort()}));
 return {schema_version:'glv-creative-eval/v1',date_policy:'account-isolated',accounts,observation_provenance,fields:FIELDS,ads,facts,range:actual_range,actual_range,requested_range:s.range,cached_range:p.range,report_currency:s.currency,account_filter:s.account,generation_id:p.generation_id,generated_at:times.sort()[0]||null,account_coverage:p.account_coverage,source_extractions,warnings,complete:true,coverage_complete,stale:!coverage_complete,metadata_coverage:{ad_count:ads.length,missing: Object.fromEntries(['ad_name','campaign_id','campaign_name','adset_id','adset_name'].map(k=>[k,ads.filter(a=>!a[k]).length]))},metric_coverage:{clicks:{available:facts.length-missingClicks,missing:missingClicks}}};
}
async function consumer(read,s){
 const key=runtime.combinedKey('last_90d');
 // readBundle normally permits previous-manifest recovery. This route reads
 // only the current publication; no previous/V1/custom/live fallback.
 const pieces=await require('./glv-history-publication.cjs').readBundle({key,read:k=>k===key+':previous'?null:read(k),validate:runtime.validateCombined});
 return pieces?render(pieces,s):null;
}
const MAX_BYTES=3.5*1024*1024;
function serialize(value){const json=JSON.stringify(value);if(Buffer.byteLength(json)>MAX_BYTES){const error=Error('Creative Eval response exceeds size budget; no rows truncated.');error.status=413;throw error;}return json;}
function createHandler({read,now=()=>new Date()}={}){return async(req,res)=>{
 const api=require('../api/glv-meta-ads-v2/fb-data.js')._test;
 res.setHeader('Cache-Control','private, no-store');
 if(!api.authorized(req))return res.status(401).json({error:'Unauthorized'});
 if(req.method!=='GET')return res.status(405).json({error:'Read-only API'});
 let s;try{s=scope(req.query||{},now());}catch{return res.status(400).json({error:'Invalid Creative Eval scope; use USD/CZK, All/TUC/TGLV and an optional since/until pair of at most 90 completed Prague days.'});}
 try{const result=await consumer(read||api.readCache,s);if(!result)throw Error('Unavailable');serialize(result);res.setHeader('X-Cache',result.stale?'STALE':'HIT');return res.json(result);}catch(error){return res.status(error.status===413?413:503).json({complete:false,error:error.status===413?error.message:'Creative Eval current publication unavailable or invalid; no live fallback.'});}
};}
module.exports={scope,render,FIELDS,consumer,createHandler,serialize,MAX_BYTES};
