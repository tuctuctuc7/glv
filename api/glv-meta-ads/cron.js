const {formatRange}=require('../../lib/glv-v1-source.cjs');
// One daily refresh owner: midnight primary plus bounded recovery opportunities.
// Scheduled runs end yesterday; authorized manual runs may include today's partial data.

const { fetchPromoFormats, sliceCachedFormats, refreshWindow, CACHE_KEY } = require('../../lib/glv-promo-format.cjs');
const { validPayload } = require('../../public/glv-meta-ads/promo-format.js');
const { campaignFacts,refillCreatorFacts,creatorFactsComplete,recoverCreatorFacts,creatorAttributionDiagnostics } = require('../../lib/glv-wl-creators.cjs');
const {fetchAdMetadata} = require('../../lib/glv-partnership.cjs');
const {scheduledRefresh,hash} = require('../../lib/glv-refresh-owner.cjs');
const AD_ACCOUNT = '359758259164738';
const FB_API = 'https://graph.facebook.com/v21.0';

const PRESETS = ['last_7d', 'last_14d', 'last_30d', 'last_90d', 'this_month', 'last_month'];
const {cutoffDate,sinceDate,monthRange} = require('../../public/glv-meta-ads/v1-dates.js');

function resolveRedisConfig(env = process.env) {
  const kvUrl = env.KV_REST_API_URL;
  const kvToken = env.KV_REST_API_TOKEN;
  const upstashUrl = env.UPSTASH_REDIS_REST_URL;
  const upstashToken = env.UPSTASH_REDIS_REST_TOKEN;
  const kvPresent = Boolean(kvUrl || kvToken);
  const upstashPresent = Boolean(upstashUrl || upstashToken);
  if (kvPresent && !(kvUrl && kvToken)) return null;
  if (upstashPresent && !(upstashUrl && upstashToken)) return null;
  if (kvUrl && kvToken) return { url: kvUrl, token: kvToken };
  if (upstashUrl && upstashToken) return { url: upstashUrl, token: upstashToken };
  return null;
}

// One wall-clock budget for every network operation, including response bodies.
// Keep 30s below Vercel's 300s cap for final serialization/logging.
function boundedFetcher(deadline) {
  return async (url, options = {}) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('Cron refresh time budget exceeded');
    const controller = new AbortController();
    let timer, rejectBudget;
    const budget = new Promise((_, reject) => { rejectBudget = reject; });
    const abort = () => {
      controller.abort();
      rejectBudget(new Error('Cron request time budget exceeded'));
    };
    const upstream = options.signal;
    upstream?.addEventListener('abort', abort, {once:true});
    timer = setTimeout(abort, Math.min(45000, remaining));
    if (upstream?.aborted) abort();
    try {
      const result = await Promise.race([budget, (async () => {
        if (controller.signal.aborted) throw new Error('Cron request time budget exceeded');
        const response = await fetch(url, {...options, signal:controller.signal});
        // Keep the HTTP status when a proxy/provider returns a non-JSON body.
        // Body consumption remains inside the abortable request budget.
        let data, bodyError;
        try { data = await response.json(); } catch (error) { bodyError = error; }
        return {ok:response.ok, status:response.status, json:async () => {
          if (bodyError) throw bodyError;
          return data;
        }};
      })()]);
      return result;
    } finally {
      clearTimeout(timer);
      upstream?.removeEventListener('abort', abort);
    }
  };
}

async function redisCmd(...args) {
  return redisCommand(boundedFetcher(Date.now() + 45000), ...args);
}

async function redisCommand(fetcher, ...args) {
  const redis = resolveRedisConfig();
  if (!redis) throw new Error('Redis is not configured with one complete credential pair');
  const r = await fetcher(redis.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${redis.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  const payload = await r.json();
  if (!r.ok) throw new Error(`Redis HTTP ${r.status}`);
  if (payload?.error) throw new Error(`Redis: ${payload.error}`);
  if (String(args[0]).toUpperCase() === 'SET' && payload?.result !== 'OK' && !(args.includes('NX') && payload?.result === null)) throw new Error('Redis SET was not acknowledged');
  return payload;
}

function getAction(actions, type) {
  if (!Array.isArray(actions)) return '0';
  const item = actions.find(a => a.action_type === type);
  return item ? item.value : '0';
}

function getFirstAction(actions, types) {
  for (const type of types) {
    const value = getAction(actions, type);
    if (Number(value) > 0) return value;
  }
  return '0';
}

const LEAD_ACTION_TYPES = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'];

function summarizeRows(rows) {
  return rows.reduce((summary, row) => {
    summary.rows += 1;
    summary.leads += Number(row['actions:lead']) || 0;
    summary.landingPageViews += Number(row['actions:landing_page_view']) || 0;
    return summary;
  }, { rows: 0, leads: 0, landingPageViews: 0 });
}

function getActionValue(action_values, type) {
  if (!Array.isArray(action_values)) return '0';
  const item = action_values.find(a => a.action_type === type);
  return item ? item.value : '0';
}

function getVideoMetric(arr) {
  if (!Array.isArray(arr) || !arr.length) return '0';
  return arr[0].value || '0';
}

function normalizeCampaign(row) {
  return {
    id: row.campaign_id || '',
    name: row.campaign_name || '',
    amount_spent: row.spend || '0',
    impressions: row.impressions || '0',
    reach: row.reach || '0',
    'actions:link_click': getAction(row.actions, 'link_click'),
    'actions:landing_page_view': getAction(row.actions, 'landing_page_view'),
    'actions:omni_purchase': getAction(row.actions, 'omni_purchase'),
    'actions:initiate_checkout': getAction(row.actions, 'initiate_checkout'),
    'actions:outbound_click': getAction(row.actions, 'outbound_click'),
    'actions:lead': getFirstAction(row.actions, LEAD_ACTION_TYPES),
    'action_values:omni_purchase': getActionValue(row.action_values, 'omni_purchase'),
    date_start: row.date_start || null,
    date_stop: row.date_stop || null,
  };
}

function normalizeAd(row, statusMap) {
  const adId = row.ad_id || row.id || '';
  return {
    id: adId,
    name: row.ad_name || '',
    status: statusMap[adId] || 'UNKNOWN',
    campaign_id: row.campaign_id || '',
    campaign_name: row.campaign_name || '',
    adset_id: row.adset_id || '',
    adset_name: row.adset_name || '',
    amount_spent: row.spend ?? null,
    impressions: row.impressions || '0',
    'actions:link_click': getAction(row.actions, 'link_click'),
    'actions:landing_page_view': getAction(row.actions, 'landing_page_view'),
    'actions:omni_purchase': getAction(row.actions, 'omni_purchase'),
    'actions:initiate_checkout': getAction(row.actions, 'initiate_checkout'),
    'actions:outbound_click': getAction(row.actions, 'outbound_click'),
    'actions:lead': getFirstAction(row.actions, LEAD_ACTION_TYPES),
    'action_values:omni_purchase': getActionValue(row.action_values, 'omni_purchase'),
    video_thruplay_watched_actions: getVideoMetric(row.video_thruplay_watched_actions),
    video_3_sec_watched_actions: getAction(row.actions, 'video_view'),
    video_p100_watched_actions: getVideoMetric(row.video_p100_watched_actions),
  };
}

async function paginate(url, fetcher) {
  let rows = [];
  let next = url;
  while (next) {
    const r = await fetcher(next);
    const data = await r.json();
    if (!r.ok || data.error || !Array.isArray(data.data)) throw new Error('Meta insights unavailable or incomplete');
    rows = rows.concat(data.data || []);
    next = data.paging?.next || null;
  }
  return rows;
}

async function writeVerifiedCache(fetcher,key,payload) {
  const serialized=JSON.stringify(payload);
  await redisCommand(fetcher,'SET',key,serialized);
  const readback=await redisCommand(fetcher,'GET',key);
  if(readback?.result!==serialized)throw new Error('Preset cache readback mismatch');
  if((await redisCommand(fetcher,'TTL',key)).result!==-1)throw new Error('Preset cache retention not verified');
  return hash(serialized);
}
function creatorIssues(rows) {
  const {resolveCreator}=require('../../public/glv-meta-ads/wl-report.js');
  return [...new Set(rows.flatMap(r=>r.creator_rows?.length?r.creator_rows:[r]).filter(r=>/(?:^|_)WL(?:_|$)/.test(r.campaign_name||r.name)&&!r.is_ghost&&(r.creator_issue||!resolveCreator(r.campaign_name||r.name,r.adset_name,r.ad_name||(r.campaign_name?r.name:undefined)).creator)).map(r=>`${r.campaign_name||r.name}${r.adset_name?' / '+r.adset_name:''}${r.ad_name?' / '+r.ad_name:''}${r.creator_issue?' — '+r.creator_issue:''}`))];
}
async function fetchAndCache(token, preset, includeToday, fetcher, {fullHistory=false,retained=false,rangeOverride}={}) {
  const { since, until } = rangeOverride||monthRange(preset, includeToday);
  const dateParam = `time_range=${encodeURIComponent(JSON.stringify({ since, until }))}`;
  const auth = `access_token=${token}`;
  const errors = [];
  const stats = { preset, since, until };
  const history=require('../../lib/glv-history-v1.cjs'),pieces={},pending={};
  try{if(!retained)await history.retain((...args)=>redisCommand(fetcher,...args),(key,value)=>writeVerifiedCache(fetcher,key,value),preset);}
  catch{return {errors:[`retention/${preset}: last-good retention unavailable`],stats};}
  async function publish(type,rows,extra={}){
    const key=`glv:${type}:${preset}`,generated_at=new Date().toISOString();
    const payload={rows,creator_version:2,...(type==='aggregate'||type==='daily'?{creator_reconciliation_version:1,creator_ad_version:1}:{}),range:{since,until},generated_at,...extra};
    if(!history.valid(type,payload))throw Error('Invalid preset source');
    const cache_sha256=await writeVerifiedCache(fetcher,key,payload);
    pieces[type]=payload;
    const partnership=type==='ads'?require('../../public/glv-meta-ads/wl-report.js').verification(rows):null;
    if(partnership)delete partnership.naming;
    stats[type]={cache_sha256,...(partnership?{wl_version:3,partnership,eligible_ad_ids:rows.filter(r=>r.partnership.status==='verified_positive').map(r=>r.id),unverified_ad_ids:rows.filter(r=>r.partnership.status!=='verified_positive').map(r=>r.id)}:{}),...summarizeRows(rows),creator_version:2,creatorIssues:creatorIssues(rows),range:{since,until},generated_at,readback_verified:true,creator_complete:type==='ads'||creatorFactsComplete(rows),...(type!=='ads'?{creator_attribution:creatorAttributionDiagnostics(rows)}:{})};
  }

  // aggregate
  try {
    const fields = 'campaign_id,campaign_name,spend,impressions,reach,actions,action_values';
    const url = `${FB_API}/act_${AD_ACCOUNT}/insights?level=campaign&fields=${fields}&${dateParam}&limit=500&${auth}`;
    const rows = await campaignFacts(url,u=>paginate(u,fetcher),r=>normalizeCampaign(require('../../lib/glv-v1-source.cjs').validateCampaign(r,{since,until},true)));
    pending.aggregate={rows};
  } catch (e) {
    errors.push(`aggregate/${preset}: ${e.message}`);
  }

  // daily
  try {
    const fields = 'campaign_id,campaign_name,spend,impressions,reach,actions,action_values';
    let prior;try{prior=JSON.parse((await redisCommand(fetcher,'GET',`glv:daily:${preset}`)).result);}catch{}
    const {shift}=require('../../lib/glv-v1-source.cjs');let window={since,until};
    if(!fullHistory&&history.valid('daily',prior)&&prior.range.since<=since&&prior.range.until>=since&&prior.range.until<=until){
      const correction=shift(until,-6),gap=shift(prior.range.until,1),start=correction<gap?correction:gap;
      window={since:start<since?since:start,until};
    }
    const url = `${FB_API}/act_${AD_ACCOUNT}/insights?level=campaign&fields=${fields}&time_range=${encodeURIComponent(JSON.stringify(window))}&time_increment=1&limit=500&${auth}`;
    const fresh = await campaignFacts(url,u=>paginate(u,fetcher),r=>normalizeCampaign(require('../../lib/glv-v1-source.cjs').validateCampaign(r,window)));
    let retainedRows=window.since===since?[]:prior.rows.filter(r=>r.date_start>=since&&r.date_stop<window.since);
    const missing=retainedRows.filter(r=>!creatorFactsComplete([r]));
    if(missing.length){
      const dates=missing.map(r=>r.date_start).sort(),repairRange={since:dates[0],until:dates[dates.length-1]};
      const repairUrl=new URL(url);repairUrl.searchParams.set('time_range',JSON.stringify(repairRange));
      const repaired=await refillCreatorFacts(missing,repairUrl.toString(),u=>paginate(u,fetcher),r=>normalizeCampaign(require('../../lib/glv-v1-source.cjs').validateCampaign(r,repairRange)));
      const byKey=new Map(repaired.map(r=>[`${r.id}:${r.date_start}`,creatorFactsComplete([r])?{...r,creator_source_generated_at:new Date().toISOString()}:r]));
      retainedRows=retainedRows.map(r=>byKey.get(`${r.id}:${r.date_start}`)||r);
    }
    const rows=[...retainedRows,...fresh];
    const source_extractions=[...(window.since===since?[]:prior.source_extractions||[{range:prior.range,generated_at:prior.generated_at}]),{range:window,generated_at:new Date().toISOString()}];
    pending.daily={rows,extra:{source_extractions,refresh_window:window}};
  } catch (e) {
    errors.push(`daily/${preset}: ${e.message}`);
  }

  // ads
  try {
    const fields = 'ad_id,ad_name,campaign_id,campaign_name,adset_id,adset_name,spend,impressions,actions,action_values,video_p100_watched_actions,video_thruplay_watched_actions';
    const url = `${FB_API}/act_${AD_ACCOUNT}/insights?level=ad&fields=${fields}&${dateParam}&sort=spend_descending&limit=50&${auth}`;
    const raw = (await paginate(url, fetcher)).map(history.validateAd);

      const metadata = await fetchAdMetadata(raw.map(r=>r.ad_id||r.id),token,fetcher);
      const statusMap = Object.fromEntries(Object.entries(metadata).map(([id,m])=>[id,m.status]));
    const rows = raw.map(r => ({...normalizeAd(r, statusMap),partnership:metadata[r.ad_id||r.id]?.partnership||{status:'unverified',reason:'metadata_unavailable',evidence:[]}}));
    await publish('ads',rows,{wl_version:3});
  } catch (e) {
    errors.push(`ads/${preset}: ${e.message}`);
  }

  for(const type of ['aggregate','daily'])if(pending[type]){
    try{
      const rows=recoverCreatorFacts(pending[type].rows,pieces.ads,{since,until},type);
      const complete=creatorFactsComplete(rows);
      let prior;try{prior=JSON.parse((await redisCommand(fetcher,'GET',`glv:${type}:${preset}`)).result);}catch{}
      // Keep an intact prior split at its real timestamp, never stamp old
      // attribution as today's extraction or erase it after a transient failure.
      if(!complete&&history.valid(type,prior)&&(creatorFactsComplete(prior.rows)||prior.rows.some(r=>r.creator_rows?.some(c=>!c.is_ghost))))throw Error('creator attribution incomplete; last-good retained');
      await publish(type,rows,{...pending[type].extra,creator_complete:complete});
    }catch(e){errors.push(`${type}/${preset}: ${e.message}`);}
  }
  if(!errors.length){
    try{
      const manifest=await history.savePublished((key,value)=>writeVerifiedCache(fetcher,key,value),preset,pieces,async key=>JSON.parse((await redisCommand(fetcher,'GET',key)).result),(...args)=>redisCommand(fetcher,...args));
      const bytes=JSON.stringify(manifest);
      if((await redisCommand(fetcher,'GET',history.key(preset))).result!==bytes)throw Error('Published bundle readback mismatch');
      const publicationHashes={};
      for(const ref of Object.values(manifest.refs)){
        const pieceBytes=(await redisCommand(fetcher,'GET',ref.key)).result;
        if(typeof pieceBytes!=='string'||hash(pieceBytes)!==ref.sha256)throw Error('Published piece readback mismatch');
        publicationHashes[ref.key]=hash(pieceBytes);
      }
      stats.publication_hashes=publicationHashes;
      stats.publication_sha256=hash(bytes);stats.bundle_readback_verified=true;
    }catch{errors.push(`bundle/${preset}: publication failed; last-good retained`);}
  }
  for(const type of ['aggregate','daily'])if(pieces[type]&&!creatorFactsComplete(pieces[type].rows))errors.push(`${type}/${preset}: creator attribution incomplete; scheduled recovery pending`);
  return { errors, stats };
}

async function refreshPromoFormatCache(token, includeToday = false, fetcher = boundedFetcher(Date.now() + 270000), {now=new Date(),fullHistory=false}={}) {
  const range = formatRange({date_preset:'promo_history',include_today:includeToday ? '1' : '0'},now);
  // Migrate an existing last-good snapshot before a potentially failing pull.
  // SET without EX only fixes expiry after a successful replacement.
  const previous = await redisCommand(fetcher,'GET',CACHE_KEY);
  let prior;
  try { prior=JSON.parse(previous?.result); } catch {}
  if (prior?.range && sliceCachedFormats(prior,prior.range,new Date(),{allowStale:true})) {
    await redisCommand(fetcher,'PERSIST',CACHE_KEY);
    const ttl=await redisCommand(fetcher,'TTL',CACHE_KEY);
    if (ttl?.result !== -1) throw new Error('Promo last-good cache retention was not verified');
  }
  const window=fullHistory?range:refreshWindow(prior,range);
  const fresh=await fetchPromoFormats(token,window,fetcher);
  const payload={...fresh,range,refresh_window:window,refresh_mode:window.since===range.since?'full_history':'rolling_7d',rows:[...(window.since===range.since?[]:prior.rows.filter(r=>r.date<window.since)),...fresh.rows]};
  if (!validPayload(payload)) throw new Error('Invalid Promo format refresh');
  const serialized = JSON.stringify(payload);
  // Keep the last reconciled history through producer outages. Freshness is
  // explicit in the read API, not implemented by deleting the only good copy.
  await redisCommand(fetcher, 'SET',CACHE_KEY,serialized);
  // Same deadline and exact key: SET acknowledgement alone is not activation.
  const readback = await redisCommand(fetcher, 'GET',CACHE_KEY);
  if (readback?.result !== serialized) throw new Error('Promo inventory cache readback mismatch');
  const {monthlyMix} = require('../../public/glv-meta-ads/promo-format.js');
  return {type:'promo_formats',cache_sha256:hash(serialized),...range,rows:payload.rows.length,unknownAds:new Set(payload.rows.filter(r=>r.format==='Unknown').map(r=>r.ad_id)).size,
    inventory_version:payload.inventory_version,funnel_version:payload.funnel_version,generated_at:payload.generated_at,readback_verified:true,refresh_mode:payload.refresh_mode,refresh_window:window,
    months:monthlyMix(payload.rows).map(m=>({month:m.month,images:m.formats.Banner.assets,videos:m.formats.Video.assets,total:m.total.assets,status:m.total.asset_status}))};
}

// Owner-only continuation receipt. Never infer completion from fresh-looking
// working keys: bind all working and immutable published bytes to a verified run.
const continuationKey=preset=>`glv:v1:continuation:${preset}`;
async function reusePreset(fetcher,preset,includeToday,now){
  try{
    const history=require('../../lib/glv-history-v1.cjs');
    const {day}=require('../../public/glv-meta-ads/v1-dates.js');
    const read=async key=>(await redisCommand(fetcher,'GET',key)).result;
    const receipt=JSON.parse(await read(continuationKey(preset)));
    if(receipt?.version!==1||receipt.day!==day(now)||receipt.includeToday!==includeToday)return null;
    const stats=receipt.stats,range=monthRange(preset,includeToday,now);
    if(stats?.preset!==preset||stats.bundle_readback_verified!==true)return null;
    const manifestBytes=await read(history.key(preset));
    if(hash(manifestBytes)!==stats.publication_sha256)return null;
    const manifest=JSON.parse(manifestBytes),pieces={};
    if(manifest.version!==1||JSON.stringify(manifest.range)!==JSON.stringify(range))return null;
    for(const type of ['aggregate','daily','ads']){
      const source=stats[type],ref=manifest.refs?.[type];
      if(!ref||ref.key!==`${history.key(preset)}:piece:${type}:${ref.sha256}`)return null;
      const bytes=await read(`glv:${type}:${preset}`),published=await read(ref.key);
      if(hash(bytes)!==source?.cache_sha256||hash(published)!==ref.sha256||stats.publication_hashes?.[ref.key]!==ref.sha256)return null;
      const payload=JSON.parse(bytes);pieces[type]=JSON.parse(published);
      const {generation_id,...publishedSource}=pieces[type];
      if(JSON.stringify(payload)!==JSON.stringify(publishedSource)||!history.valid(type,payload,now))return null;
      if(payload.range.since!==range.since||payload.range.until!==range.until||day(new Date(payload.generated_at))!==day(now))return null;
      if(source.generated_at!==payload.generated_at||source.readback_verified!==true||source.creator_complete!==true)return null;
      if(type!=='ads'&&(!creatorFactsComplete(payload.rows)||creatorAttributionDiagnostics(payload.rows).unresolved_facts>0))return null;
      if(type==='ads'&&readbackCreators(payload.rows,type).unresolved_facts>0)return null;
      for(const key of [`glv:${type}:${preset}`,ref.key])if((await redisCommand(fetcher,'TTL',key)).result!==-1)return null;
    }
    history.validate(pieces);
    if((await redisCommand(fetcher,'TTL',history.key(preset))).result!==-1)return null;
    return {errors:[],stats:{...stats,reused:true}};
  }catch{return null;}
}

async function runRefresh(token, includeToday, {timeoutMs = 270000,fullHistory=false} = {}) {
  const deadline=Date.now()+timeoutMs;
  const fetcher = require('../../lib/glv-meta-retry.cjs').metaRetryFetcher(boundedFetcher(deadline),deadline);
  const allErrors = [];
  const summaries = [];
  // Remove legacy expiry on ALL valid preset histories before any Meta/FX work
  // can consume the shared budget, not just on the preset reached by the loop.
  try{for(const preset of PRESETS)await require('../../lib/glv-history-v1.cjs').retain((...args)=>redisCommand(fetcher,...args),(key,value)=>writeVerifiedCache(fetcher,key,value),preset);}
  catch{return {allErrors:['Last-good retention unavailable; extraction not started'],summaries,freshness:verifyTabFreshness([],includeToday),hashes:{}};}
  let forceIntent;
  try{
    const bytes=(await redisCommand(fetcher,'GET','glv:history:force')).result;
    if(bytes){forceIntent=JSON.parse(bytes);if(!['pending','complete'].includes(forceIntent.status))throw Error('Invalid force intent');}
    if(fullHistory&&forceIntent?.status!=='pending'){
      forceIntent={status:'pending',requested_at:new Date().toISOString()};
      await writeVerifiedCache(fetcher,'glv:history:force',forceIntent);
    }
  }catch{return {allErrors:['Durable force intent unavailable'],summaries,freshness:verifyTabFreshness([],includeToday),hashes:{}};}
  const forcePresets=fullHistory||forceIntent?.status==='pending';
  let freshness,hashes;
  // Start the single bounded history pull alongside the old sequential preset
  // refreshes, so it does not add another full history budget at their end.
  // Attach both handlers immediately: failures must never become unhandled.
  const formatRefresh = refreshPromoFormatCache(token,includeToday,fetcher,{fullHistory}).then(
    stats=>({stats}), error=>({error:error.message})
  );
  // WL's historical default must not sit behind every rolling preset.
  for (const preset of ['last_month',...PRESETS.filter(p=>p!=='last_month')]) {
    const now=new Date();
    // Explicit partial-day/force requests and durable pending force intent
    // always extract; ordinary continuations alone may reuse complete bundles.
    const reused=!includeToday&&!forcePresets?await reusePreset(fetcher,preset,includeToday,now):null;
    const result = reused||await fetchAndCache(token, preset, includeToday,fetcher,{fullHistory:forcePresets,retained:true});
    if(!reused&&!result.errors.length){
      try{await writeVerifiedCache(fetcher,continuationKey(preset),{version:1,day:require('../../public/glv-meta-ads/v1-dates.js').day(now),includeToday,stats:result.stats});}
      catch{result.errors.push(`continuation/${preset}: readback failed`);}
    }
    allErrors.push(...result.errors);
    summaries.push(result.stats);
  }

  if(!allErrors.length&&forceIntent?.status==='pending'){
    try{await writeVerifiedCache(fetcher,'glv:history:force',{...forceIntent,status:'complete'});}
    catch{allErrors.push('Force completion readback failed');}
  }
  // One history pull per existing daily job, not one ad-level pull per preset.
  // Replace the rolling window; explicit full_history rebuilds older facts too.
  const formatResult = await formatRefresh;
  if (formatResult.error) allErrors.push(`promo_formats: ${formatResult.error}`);
  else summaries.push(formatResult.stats);
  freshness=verifyTabFreshness(summaries,includeToday);
  if(!freshness.all_tabs_verified)allErrors.push('All-tabs freshness verification incomplete');
  hashes={};
  for(const summary of summaries){
    Object.assign(hashes,summary.publication_hashes||{});
    if(summary.publication_sha256)hashes[require('../../lib/glv-history-v1.cjs').key(summary.preset)]=summary.publication_sha256;
    if(summary.type==='promo_formats')hashes[CACHE_KEY]=summary.cache_sha256;
    else for(const type of ['aggregate','daily','ads'])if(summary[type]?.cache_sha256)hashes[`glv:${type}:${summary.preset}`]=summary[type].cache_sha256;
  }
  return {allErrors, summaries, freshness, hashes};
}

function verifyTabFreshness(summaries,includeToday=false,now=new Date()){
  // Consumer inventory: ordinary tabs use the selected preset, independent
  // Promo Creative sections share history, WL defaults to last_month ads.
  // Historical selections stop at their own end, not an invented yesterday row.
  const byPreset=new Map(summaries.filter(s=>s.preset).map(s=>[s.preset,s]));
  const fresh=stamp=>{const age=now-Date.parse(stamp);return Number.isFinite(age)&&age>=-60000&&age<=90000000;};
  const presetOK=(preset,types)=>byPreset.get(preset)?.bundle_readback_verified===true&&types.every(type=>{const source=byPreset.get(preset)?.[type],expected=monthRange(preset,includeToday,now);return source?.readback_verified===true&&source.creator_complete!==false&&source.range?.since===expected.since&&source.range?.until===expected.until&&fresh(source.generated_at);});
  const tabs={};
  for(const tab of ['czsk','czsk-triage','czsk-promo','czsk-leadgen','us']){
    const types=['aggregate','daily',...(['czsk','us'].includes(tab)?['ads']:[])];
    tabs[tab]={verified:PRESETS.every(p=>presetOK(p,types)),sources:types,presets:PRESETS};
  }
  const history=summaries.find(s=>s.type==='promo_formats');
  tabs['czsk-promo-creative']={verified:Boolean(history?.readback_verified&&history.since==='2026-03-01'&&history.until===cutoffDate(includeToday,now)&&history.funnel_version===1&&fresh(history.generated_at)),sources:['promo_formats','promo_concepts'],through:history?.until||null};
  tabs.wl={verified:presetOK('last_month',['ads']),sources:['ads'],presets:['last_month'],through:monthRange('last_month',includeToday,now).until,custom_ranges:'live; verified by WL reader, not scheduled history'};
  return {through:cutoffDate(includeToday,now),all_tabs_verified:Object.values(tabs).every(t=>t.verified),tabs};
}

function readbackCreators(rows,type){
  if(type==='aggregate'||type==='daily')return creatorAttributionDiagnostics(rows);
  if(type!=='ads')return null;
  const counts={ad_name_facts:0,legacy_fallback_facts:0,unresolved_facts:0},creators=new Set();
  const {resolveCreator}=require('../../public/glv-meta-ads/wl-report.js');
  for(const row of rows.filter(r=>r.partnership?.status==='verified_positive')){
    const result=resolveCreator(row.campaign_name,row.adset_name,row.name);
    if(!result.creator)counts.unresolved_facts++;
    else{counts[result.source==='ad'?'ad_name_facts':'legacy_fallback_facts']++;creators.add(result.creator);}
  }
  return {...counts,creators:[...creators].sort(),scope:'partnership-positive ads'};
}

// Bearer-authenticated diagnostics use the actual native consumer, cache-only.
// No owner lease, receipts, metadata refresh, live Graph fallback or publication.
async function readOnlyAudit({includePayload=false,scope,deadline=Date.now()+60000}={}){
  const read=require('./fb-data.js').readOnly;
  const scopes=[...PRESETS.flatMap(preset=>['aggregate','daily','ads'].map(type=>({preset,type}))),...['promo_formats','promo_concepts'].map(type=>({preset:'promo_history',type}))];
  const datasets=[];
  const selected=includePayload?[scope]:scopes;
  for(const scope of selected){
    if(Date.now()>=deadline){datasets.push({...scope,status:'unavailable',reason:'audit_budget_exhausted'});continue;}
    const response={code:200,setHeader(){},status(code){this.code=code;return this;},json(payload){this.payload=payload;}};
    try{
      await read({method:'GET',query:{type:scope.type,date_preset:scope.preset}},response);
      const payload=response.payload;
      if(response.code!==200||!Array.isArray(payload?.rows))throw Error('Native publication unavailable');
      const requested=payload.requested_range||payload.freshness?.requested_range||payload.range;
      datasets.push({...scope,status:'readable',range:payload.range,requested_range:requested,
        generation_id:payload.generation_id||null,generated_at:payload.generated_at,
        stale:payload.stale===true||payload.freshness?.status==='stale',coverage_complete:payload.coverage_complete??(payload.range.since===requested.since&&payload.range.until===requested.until),
        creator_attribution:readbackCreators(payload.rows,scope.type),sha256:hash(JSON.stringify(payload)),...(includePayload?{payload}:{})});
    }catch{datasets.push({...scope,status:'unavailable',reason:'native_publication_unavailable'});}
  }
  return {ok:datasets.every(d=>d.status==='readable'),read_only:true,version:'v1',datasets};
}

async function handler(req, res) {
  // Vercel cron passes this header; block unauthorised calls
  const cronSecret = process.env.CRON_SECRET || process.env.GLV_META_CRON_SECRET;
  const token = process.env.GLV_META_FB_ACCESS_TOKEN || process.env.FB_ACCESS_TOKEN;
  const redis = resolveRedisConfig();
  if (!cronSecret || !token || !redis) {
    return res.status(500).json({
      ok: false,
      message: 'GLV Meta Ads cron is not configured in agenthic-lab yet. Add GLV_META_CRON_SECRET, GLV_META_FB_ACCESS_TOKEN, KV_REST_API_URL, and KV_REST_API_TOKEN.',
    });
  }

  if (req.headers['authorization'] !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if(['1','true'].includes(String(req.query?.read_only||'').toLowerCase())){
    res.setHeader('Cache-Control','private, no-store');
    const includePayload=['1','true'].includes(String(req.query?.include_payload||'').toLowerCase());
    const scope={type:req.query?.type,preset:req.query?.date_preset};
    const validScope=['aggregate','daily','ads'].includes(scope.type)?PRESETS.includes(scope.preset):['promo_formats','promo_concepts'].includes(scope.type)&&scope.preset==='promo_history';
    if(includePayload&&!validScope)return res.status(400).json({error:'Payload readback requires one native type and date_preset (promo_history for Promo).'});
    const result=await readOnlyAudit({includePayload,scope});
    return res.status(result.ok?200:503).json(result);
  }

  const includeToday = ['1', 'true'].includes(String(req.query?.include_today || '').toLowerCase());
  const fullHistory=['1','true'].includes(String(req.query?.full_history||'').toLowerCase());
  const deadline=Date.now()+270000;
  const redisFetcher=boundedFetcher(deadline);
  // Metadata is a separately verified dimension. A same-cutoff performance
  // receipt must not skip renamed campaigns or force expensive history pulls.
  const names=require('../../lib/glv-v1-campaign-metadata.cjs');
  const namesOnly=['1','true'].includes(String(req.query?.names_only||'').toLowerCase());
  const campaignId=req.query?.campaign_id;
  if(campaignId!==undefined&&(typeof campaignId!=='string'||!/^\d+$/.test(campaignId)))return res.status(400).json({error:'Invalid campaign ID'});
  const readNamesValue=async key=>{const bytes=(await redisCommand(redisFetcher,'GET',key)).result;return bytes?JSON.parse(bytes):null;};
  let campaign_metadata;
  const refreshNames=async()=>{
  if(namesOnly)try{
    const refreshed=await names.refresh({accounts:[{id:AD_ACCOUNT}],tokenFor:()=>token,redis:(...args)=>redisCommand(redisFetcher,...args),fetcher:redisFetcher,deadline:Math.min(deadline-10000,Date.now()+30000)});
    const {metadata,...diagnostics}=refreshed;
    if(campaignId)diagnostics.requested_campaign=metadata.accounts.flatMap(a=>a.campaigns.filter(c=>c.id===campaignId));
    campaign_metadata=diagnostics;
  }catch{campaign_metadata={readback_verified:false,error:'Campaign metadata refresh failed; prior labels retained'};}
  };
  const metadataAudit=async()=>{
    // Full consumer readback is an explicit operator audit, not another heavy
    // pass over all publications on every scheduled refresh.
    if(!namesOnly&&!campaignId)return [];
    try{
      const metadata=await names.read(readNamesValue);
      return await names.auditPublished(readNamesValue,metadata,{v2Enabled:false,campaignId,deadline:deadline-5000});
    }catch{return [{status:'audit_unavailable',reason:'readback_failed'}];}
  };
  if(namesOnly){
    try{
      const result=await scheduledRefresh({redis:(...args)=>redisCommand(redisFetcher,...args),keys:[],through:'campaign_metadata',lockKey:'glv:v1:metadata:lease',stateKey:'glv:v1:metadata:complete',refresh:async()=>{
        await refreshNames();return {allErrors:campaign_metadata.readback_verified?[]:[campaign_metadata.error],summaries:await metadataAudit(),freshness:{all_tabs_verified:false}};
      }});
      const busy=result.skipped==='refresh_in_progress';
      const auditFailed=result.summaries?.some(s=>s.status==='audit_unavailable');
      return res.status(busy?202:campaign_metadata.readback_verified&&!auditFailed?200:500).json({ok:!busy&&campaign_metadata.readback_verified&&!auditFailed,metadata_only:true,skipped:result.skipped,campaign_metadata,summaries:result.summaries});
    }catch{return res.status(500).json({ok:false,metadata_only:true,error:'Campaign metadata coordination failed; prior facts retained'});}
  }
  let result;
  try{
    result=await scheduledRefresh({
      redis:(...args)=>redisCommand(redisFetcher,...args),
      contract:'v1-native-published-v2',
      refresh:()=>runRefresh(token,includeToday,{fullHistory,timeoutMs:Math.max(0,deadline-Date.now()-10000)}),
      keys:[...PRESETS.flatMap(p=>[...['aggregate','daily','ads'].map(t=>`glv:${t}:${p}`),require('../../lib/glv-history-v1.cjs').key(p)]),CACHE_KEY],
      through:cutoffDate(includeToday),force:includeToday||fullHistory
    });
  }catch(error){
    console.error(JSON.stringify({event:'glv-meta-ads-cron',message:'Refresh coordination failed',error:error.message}));
    return res.status(500).json({ok:false,message:'Refresh coordination failed; next scheduled invocation can retry',freshness:{all_tabs_verified:false}});
  }
  const {allErrors,summaries,freshness,skipped}=result;
  if(campaign_metadata){
    if(!campaign_metadata.readback_verified)allErrors.push(campaign_metadata.error);
    freshness.campaign_metadata=campaign_metadata;
    const consumers=await metadataAudit();
    if(consumers.some(s=>s.status==='audit_unavailable'))allErrors.push('Campaign metadata consumer audit unavailable');
    summaries.push({type:'campaign_metadata',...campaign_metadata,consumers});
  }
  const success = allErrors.length === 0;
  const through = cutoffDate(includeToday);
  const coverageNote = includeToday ? ' including partial current day' : '';
  const message = skipped ? `Cache refresh skipped: ${skipped} — target ${through}` : success
    ? `Cache refreshed for ${PRESETS.join(', ')} — data through ${through}${coverageNote}`
    : `Cache refresh completed with errors: ${allErrors.join('; ')}`;

  console.log(JSON.stringify({ event: 'glv-meta-ads-cron', message, skipped, freshness, summaries },(key,value)=>['eligible_ad_ids','unverified_ad_ids'].includes(key)?undefined:value));
  res.status(skipped==='refresh_in_progress'?202:success?200:500).json({ ok: success&&skipped!=='refresh_in_progress', message, skipped, summaries, freshness });
}

module.exports = handler;
module.exports._test = { normalizeAd, fetchAndCache, cutoffDate, sinceDate, monthRange, redisCmd, summarizeRows, normalizeCampaign, resolveRedisConfig, refreshPromoFormatCache, runRefresh };
