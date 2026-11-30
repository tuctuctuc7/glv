/* Independent report state: never consumes legacy normalized/positive-spend creatives. */
(function(){
 'use strict';
 const model=window.GlvWlReport,host=document.getElementById('panel-wl');
 const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const el=id=>document.getElementById('wl-'+id);
 let verification={verified:0,noPositive:0,unavailable:0,naming:[]};
 let rows=[],sequence=0,controller,loadedKey='',loadedDay='',stamp='',range=null;
 const fresh=timestamp=>{const age=Date.now()-Date.parse(timestamp);return typeof timestamp==='string'&&Number.isFinite(age)&&age>=0&&age<=25*60*60*1000;};
 const today=()=>MadV2Dates.commonCutoff();
 host.innerHTML=`<div class="wl-toolbar" aria-label="WL report filters">
 <label>Campaign<select id="wl-campaign"><option value="__all">All campaigns</option></select></label>
 <label>Market<select id="wl-market"><option value="__all">All markets</option><option value="__none">None</option><option>CZSK</option><option>US</option><option value="__unresolved">Unresolved market</option></select></label>
 <div><label>Date<select id="wl-date"><option value="last_month">LAST FULL MONTH</option><option value="custom">Custom range</option></select></label><div id="wl-custom" hidden><label>From<input type="date" id="wl-from"></label><label>To<input type="date" id="wl-to"></label><button id="wl-apply" type="button">Apply</button></div></div>
 <label>Creator<select id="wl-creator"><option value="__all">All creators</option><option value="__none">None</option>${model.creators.map(c=>`<option>${c}</option>`).join('')}<option value="__unresolved">Unresolved attribution</option></select></label>
 </div><div class="wl-status-row"><p id="wl-status" role="status"></p><button type="button" id="wl-reload">Reload WL</button></div>
 <details class="wl-method"><summary>Report methodology · ${reportCurrency}</summary><p>Only ads with verified positive Facebook or Instagram partnership sponsor metadata are included, across CZSK and US regardless of campaign naming. Missing metadata is unverified and excluded, not confirmed disabled. Metadata describes current configuration at refresh time, not historical enablement. General all-ad metrics are unchanged. A supported explicit creator_PAC_variant ad-name prefix takes precedence. During migration, legacy ads retain campaign-first, then ad-set-name fallback. Multiple matches at the chosen level remain unresolved. Unknown or ambiguous attribution is disclosed and retained in totals, never inferred from a PAC. ActionKate PAC 462 spend is excluded only from reported spend. All revenue and purchases remain; creative rows and standard ROAS use actual spend. Ratios use summed inputs. Missing inputs or nonpositive denominators show —. Dates are inclusive account-local labels: Prague / Los Angeles, without rebucketing. Existing shared scheduled refresh; custom ranges are fetched live. Attribution can change after the original report.</p></details>
 <div id="wl-warning" role="status" data-notice-severity="info" hidden></div><div id="wl-issues" role="alert" data-mad-notice="critical" hidden></div><div id="wl-results"></div>`;
 const initial=MadV2Dates.rangeFor('last_month');el('from').value=initial.since;el('to').value=initial.until;
 restoreV2ControlElements(true);
 const headers={overview:['Creator',moneyLabel('Actual spend CZK'),moneyLabel('Excluded CZK'),moneyLabel('Reported spend CZK'),moneyLabel('Meta-attributed revenue CZK'),'Purchases','Standard ROAS','Adjusted ROAS'],market:['Creator','Market',moneyLabel('Actual CZK'),moneyLabel('Reported CZK'),moneyLabel('Meta-attributed revenue CZK'),'Purchases','Standard ROAS'],creative:['PAC / asset label','Market',moneyLabel('Spend CZK'),moneyLabel('Meta-attributed revenue CZK'),'Purchases','ROAS']};
 const fmt=(n,ratio=false)=>n===null?'—':n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+(ratio?'×':'');
 const creator=r=>r.creator||`Unresolved: ${r.campaign}`;
 function table(id,title,kind,data){
  const showAccount=reportAccount==='All'||new Set(rows.map(r=>r.accountId)).size>1;
  const assetLabel=r=>r.label+(showAccount?' · '+({'359758259164738':'TUC','1021777267558882':'TGLV'}[r.accountId]||r.accountId||'Unknown account'):'');
  const cells=r=>kind==='overview'?[creator(r),fmt(r.actual),fmt(r.excluded),fmt(r.reported),fmt(r.revenue),r.purchases??'—',fmt(r.standard,true),r.excluded===0&&r.adjusted!==null?'same as standard':fmt(r.adjusted,true)]:kind==='market'?[creator(r),r.market||'Unresolved',fmt(r.actual),fmt(r.reported),fmt(r.revenue),r.purchases??'—',fmt(r.standard,true)]:[assetLabel(r),r.market||'Unresolved',fmt(r.actual),fmt(r.revenue),r.purchases??'—',fmt(r.standard,true)];
  return `<section class="wl-section" id="${id}"><h3>${escape(title)}</h3><div class="wl-scroll" tabindex="0" role="region" aria-label="${escape(title)} table"><table><caption class="sr-only">${escape(title)}</caption><thead><tr>${headers[kind].map((h,i)=>`<th scope="col"${kind==='overview'&&i===3?' class="wl-reported"':''}>${escape(h)}</th>`).join('')}</tr></thead><tbody>${data.map(r=>`<tr${r.creator==='Total'?' class="wl-total"':''}>${cells(r).map((c,i)=>i===0?`<th scope="row">${escape(c)}</th>`:`<td${kind==='overview'&&i===3?' class="wl-reported"':''}>${escape(c)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${headers[kind].length}">No WL ads in this selection.</td></tr>`}</tbody></table></div></section>`;
 }
 function render(){
  const filters=Object.fromEntries(['campaign','market','creator'].map(k=>{const v=el(k).value;return [k,v==='__all'?null:v==='__none'?[]:[v==='__unresolved'?null:v]];}));
  const report=model.report(rows,filters);
  const missing=[...new Set(report.rows.filter(r=>!r.creator||!r.market).map(r=>`${r.campaign}${r.adset?' / '+r.adset:''}${!r.creator?' / '+r.adName+' — '+r.creatorStatus:''}`))];
  const conflicts=[...new Set(report.rows.map(r=>r.creatorNotice).filter(Boolean))];
  el('warning').hidden=false;
  el('warning').innerHTML=`<p>Partnership verification · entire requested range: ${verification.verified} verified-positive ads included; ${verification.noPositive} without positive sponsor metadata and ${verification.unavailable} unavailable metadata lookups excluded. Unverified does not mean disabled.</p>`+(verification.naming.length?`<details><summary>Naming / metadata discrepancies (${verification.naming.length})</summary><ul>${verification.naming.map(n=>`<li>${escape(n)}</li>`).join('')}</ul></details>`:'')+(conflicts.length?`<strong>Parent naming conflicts — valid ad-name creator attribution retained.</strong><ul>${conflicts.map(n=>`<li>${escape(n)}</li>`).join('')}</ul>`:'');
  el('issues').hidden=!(missing.length||verification.unavailable);
  el('issues').innerHTML=(verification.unavailable?`<p>Partnership verification incomplete: ${verification.unavailable} metadata lookups failed. These ads are excluded, so WL performance may be incomplete. Retry after source recovery.</p>`:'')+(missing.length?`<strong>Unresolved creator or market attribution. These ads remain in totals; no creator is invented. Check the explicit ad name or legacy parent naming.</strong><ul>${missing.map(n=>`<li>${escape(n)}</li>`).join('')}</ul>`:'');
  const unresolved=report.unresolvedOverview;
  el('results').innerHTML=(report.rows.length?'':'<p>No WL ads in this selection.</p>')+table('wl-overview','Creator overview','overview',[...report.overview,...unresolved,{creator:'Total',...report.total}])+table('wl-market-table','Performance by market','market',report.markets)+`<h2>Creative performance · Actual spend / standard ROAS</h2>`+['Kristyna','ActionKate','befit_over40'].map(c=>table('wl-creative-'+c,c,'creative',report.creatives[c])).join('')+(report.creatives.null.length?table('wl-unresolved','Unresolved creator · source assets','creative',report.creatives.null):'');
 }
 function scope(){return el('date').value==='last_month'?MadV2Dates.rangeFor('last_month'):{since:el('from').value,until:el('to').value};}
 async function load(force=false){
  const requested=scope(),key=JSON.stringify(requested);
  const dateError=MadDatePolicy.customError(requested,true);if(dateError){el('status').dataset.noticeSeverity='critical';el('status').textContent=dateError;return;}
  if(!force&&key===loadedKey&&loadedDay===today()&&fresh(stamp))return;
  const generation=++sequence;controller?.abort();controller=new AbortController();
  const retained=loadedKey===key;
  if(!retained){loadedKey='';rows=[];el('results').innerHTML='';el('warning').hidden=true;el('issues').hidden=true;}
  const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
  if(!valid(requested.since)||!valid(requested.until)||requested.since>requested.until){el('status').dataset.noticeSeverity='critical';el('status').textContent='Choose a valid inclusive date range.';return;}
  if(!retained)el('status').dataset.noticeSeverity='info';
  el('status').textContent=`Loading WL · ${requested.since} – ${requested.until}…`;
  const query=new URLSearchParams({type:'ads',wl:'1',currency:reportCurrency,account:reportAccount});
  if(el('date').value==='last_month')query.set('date_preset','last_month');else query.set('time_range',key);
  const timer=setTimeout(()=>controller?.abort(),60000);
  try{
   const response=await fetch('/api/glv-meta-ads-v2/fb-data?'+query,{cache:'no-store',signal:controller.signal});
   if(!response.ok)throw new Error('unavailable');const data=await response.json();
   if(generation!==sequence)return;
   const freshness=MadV2Freshness.validate(data,{range:requested,currency:reportCurrency,account:reportAccount,available:true});
   if(data.wl_version!==3||!Array.isArray(data.rows)||data.range?.since!==requested.since||data.range?.until!==requested.until||data.rows.some(r=>typeof r.campaign_name!=='string'||!r.campaign_name||!model.validPartnership(r.partnership)))throw new Error('incomplete');
   verification=model.verification(data.rows);rows=model.normalize(data.rows);range=requested;stamp=data.generated_at;loadedKey=key;loadedDay=today();
   const previous=el('campaign').value;const options=new Map(rows.map(r=>[r.campaignId,r.campaign]));
   el('campaign').innerHTML='<option value="__all">All campaigns</option><option value="__none">None</option>'+[...options].map(([id,name])=>`<option value="${escape(id)}">${escape(name)}</option>`).join('');
   // A disappeared selection remains None, never silently expands to All.
   el('campaign').value=previous==='__all'||previous==='__none'||options.has(previous)?previous:'__none';
   el('status').textContent=`${range.since} – ${range.until} · Account-local dates · ${reportCurrency} · Source refreshed ${new Date(stamp).toLocaleString('en-GB',{timeZone:'Europe/Prague'})} Prague`;
   el('status').dataset.noticeSeverity=MadNoticePolicy.freshness(freshness.warning,[data]);
   if(freshness.warning)el('status').textContent+=' · '+freshness.warning;
   render();
  }catch(error){if(generation!==sequence)return;el('status').dataset.noticeSeverity='critical';el('status').innerHTML=(retained?'Stale last-good retained · actual range '+escape(range.since)+' → '+escape(range.until)+' · source '+escape(stamp)+'. Refresh unavailable. ':'WL data unavailable. No results are shown for this range. ')+'<button type="button" id="wl-retry">Retry</button>';el('retry').addEventListener('click',()=>load(true));}
  finally{clearTimeout(timer);}
 }
 ['campaign','market','creator'].forEach(k=>el(k).addEventListener('change',()=>{if(loadedKey)render();}));
 el('date').addEventListener('change',()=>{el('custom').hidden=el('date').value!=='custom';if(el('date').value==='last_month')void load();});
 el('apply').addEventListener('click',()=>load());el('reload').addEventListener('click',()=>load(true));
 document.getElementById('tab-wl').addEventListener('click',()=>load());
 const resume=()=>{if(document.visibilityState!=='hidden'&&document.getElementById('tab-wl').classList.contains('active'))void load();};
 window.addEventListener('focus',resume);document.addEventListener('visibilitychange',resume);setInterval(resume,60000);
 window.GlvWlUI={load};
})();
