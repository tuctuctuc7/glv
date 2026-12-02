/* Independent Creative Eval browser controller. Source extracts stay in memory. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CreativeEvalUI=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const FIELDS=['ad_index','date','spend','revenue','purchases','impressions','clicks','lpv'];
const ACCOUNTS={TUC:'359758259164738',TGLV:'1021777267558882'};
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const validRange=r=>r&&validDate(r.since)&&validDate(r.until)&&r.since<=r.until;
function decode(payload,currency){
 const fail=()=>{throw new Error('Creative extract validation failed; prior data retained.');};
 if(payload?.schema_version!=='glv-creative-eval/v1'||payload.report_currency!==currency||JSON.stringify(payload.fields)!==JSON.stringify(FIELDS)||!(validRange(payload.range)||(payload.range===null&&payload.actual_range===null&&Array.isArray(payload.facts)&&payload.facts.length===0))||!validRange(payload.requested_range)||!payload.generation_id||!Number.isFinite(Date.parse(payload.generated_at))||!Array.isArray(payload.ads)||!Array.isArray(payload.facts)||!Array.isArray(payload.warnings)||!payload.account_coverage||!payload.source_extractions)fail();
 const ads=new Set(),facts=new Set();
 for(const ad of payload.ads){if(!ad||ACCOUNTS[ad.account_label]!==ad.account_id||!['CZSK','US'].includes(ad.market)||(ad.account_label==='TGLV'&&ad.market!=='US')||!['ad_name','adset_id','adset_name','campaign_id','campaign_name'].every(k=>ad[k]===null||typeof ad[k]==='string')||typeof ad.ad_id!=='string'||!ad.ad_id)fail();const key=JSON.stringify(ad);if(ads.has(key))fail();ads.add(key);}
 for(const f of payload.facts){if(!Array.isArray(f)||f.length!==8||!Number.isInteger(f[0])||!payload.ads[f[0]]||!validDate(f[1])||f[1]<(payload.range||payload.requested_range).since||f[1]>(payload.range||payload.requested_range).until||![2,3,4,5,6,7].every(i=>f[i]===null||typeof f[i]==='number'&&Number.isFinite(f[i])))fail();const ad=payload.ads[f[0]];const key=JSON.stringify([ad.account_id,ad.ad_id,f[1]]);if(facts.has(key))fail();facts.add(key);}
 return payload.facts.map(f=>({...payload.ads[f[0]],date:f[1],spend:f[2],revenue:f[3],purchases:f[4],impressions:f[5],clicks:f[6],lpv:f[7]}));
}
function periodChildren(parent,child,periods){
 const ids=new Set(parent.provenance.map(p=>p.ad_id));
 return periods.filter(p=>p.account_id===parent.account_id&&p.concept===parent.concept&&p.provenance.some(r=>ids.has(r.ad_id))).flatMap(p=>p.children.filter(c=>c.variant===child.variant).map(c=>({...c,period:p.period.since+' – '+p.period.until}))).sort((a,b)=>a.period.localeCompare(b.period));
}
const STORE='glv-creative-eval-controls-v1';
const columns=[['spend','Spend'],['purchases','Purchases'],['roas','ROAS'],['ctr','CTR (all clicks)'],['cpm','CPM'],['cost_lpv','Cost / LPV'],['cvr','CVR (purchases / LPV)']];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function mount(panel,{currency='USD',model,fetcher=fetch,storage=sessionStorage}={}){
 let state={market:'CZSK',accounts:['TUC','TGLV'],groups:['BAU','WL','Promo'],since:'',until:'',grain:'total',search:'',sort:'spend',direction:'desc'};
 try{const saved=JSON.parse(storage.getItem(STORE));if(saved?.version===1){const s=saved.state;if(['CZSK','US'].includes(s.market)&&Array.isArray(s.accounts)&&s.accounts.every(x=>x in ACCOUNTS)&&Array.isArray(s.groups)&&s.groups.every(x=>['BAU','WL','Promo'].includes(x))&&['total','day','week','month'].includes(s.grain))state={...state,...s};}}catch{}
 let computed=null;
 let payload=null,rows=[],sequence=0,pending=null,error='',expanded=new Set(),lastSortClick=null;
 const save=()=>{try{storage.setItem(STORE,JSON.stringify({version:1,state}));}catch{}};
 const checks=(kind,values)=>`<fieldset id="ce-${kind}"><legend>${kind==='accounts'?'Accounts':'Campaign groups'}</legend><button type="button" data-ce-${kind}="none">None</button><button type="button" data-ce-${kind}="all">All</button>${values.map(v=>`<label><input type="checkbox" data-ce-${kind}="${v}" ${state[kind].includes(v)?'checked':''}>${v}</label>`).join('')}</fieldset>`;
 panel.innerHTML=`<section class="ce-section"><h2>Creative Eval</h2><div class="ce-controls"><label>Market<select id="ce-market"><option>CZSK</option><option>US</option></select></label>${checks('accounts',['TUC','TGLV'])}<label>From<input id="ce-from" type="date"></label><label>To<input id="ce-to" type="date"></label><label>Grain<select id="ce-grain"><option value="total">Total</option><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select></label>${checks('groups',['BAU','WL','Promo'])}<label class="ce-search">Campaign / source name<input id="ce-search" type="search" placeholder="Search original names"></label></div><p id="ce-date-error" role="status"></p><p id="ce-status" role="status">Open this tab to load creative history.</p><p id="ce-notice"></p><details id="ce-provenance"><summary>Coverage and source details</summary><pre></pre></details><div class="ce-scroll" tabindex="0" aria-label="Creative evaluation table"><table id="ce-table"><thead><tr><th scope="col">Concept / variant</th>${columns.map(([key,label])=>`<th scope="col" data-ce-column="${key}" aria-sort="none"><button type="button" data-ce-sort="${key}">${label}${['spend','cpm','cost_lpv'].includes(key)?' ('+currency+')':''}</button></th>`).join('')}</tr></thead><tbody></tbody></table></div></section>`;
 const el=id=>panel.querySelector('#'+id);
 const sourceNodes=new Map();let sourceSerial=0;
 function showSources(details,offset=0){
  const node=sourceNodes.get(details.dataset.ceSources);if(!node)return;
  if(!details.open){details.querySelector('div').replaceChildren();return;}
  const unique=new Map();for(const p of node.provenance){const key=JSON.stringify([p.account_id,p.ad_id,p.ad_name]);if(!unique.has(key))unique.set(key,p);}
  const sources=[...unique.values()],page=sources.slice(offset,offset+20);
  details.querySelector('div').innerHTML=`<p role="status">${offset+1}–${offset+page.length} of ${sources.length} source identities</p><ul>${page.map(p=>`<li>${esc(p.ad_name)} — Ad ID: ${esc(p.ad_id)} · Account: ${esc(p.account_id)}</li>`).join('')}</ul>${offset?`<button type="button" data-ce-source-page="${offset-20}">Previous sources</button>`:''}${offset+20<sources.length?`<button type="button" data-ce-source-page="${offset+20}">Next sources</button>`:''}`;
 }
 panel.addEventListener('toggle',event=>{if(event.target.matches('.ce-row-sources'))showSources(event.target);},true);
 panel.addEventListener('click',event=>{const b=event.target.closest('[data-ce-source-page]');if(b){const details=b.closest('details');showSources(details,Number(b.dataset.ceSourcePage));details.querySelector('summary').focus({preventScroll:true});}});
 el('ce-market').value=state.market;el('ce-grain').value=state.grain;el('ce-search').value=state.search;
 function sync(){el('ce-groups').hidden=state.market==='US';for(const [id,key] of [['ce-from','since'],['ce-to','until']]){el(id).value=state[key];if(payload){el(id).min=(payload.range||payload.requested_range).since;el(id).max=(payload.range||payload.requested_range).until;}}for(const kind of ['accounts','groups'])panel.querySelectorAll(`input[data-ce-${kind}]`).forEach(i=>i.checked=state[kind].includes(i.dataset[kind==='accounts'?'ceAccounts':'ceGroups']));}
 const formats=[0,2].map(minimumFractionDigits=>new Intl.NumberFormat('en-US',{maximumFractionDigits:2,minimumFractionDigits}));
 function format(key,value){if(value==null)return '—';return formats[['spend','cpm','cost_lpv','roas'].includes(key)?1:0].format(value)+(['ctr','cvr'].includes(key)?'%':'');}
 function sort(list){return [...list].sort((a,b)=>{const x=a.metrics[state.sort],y=b.metrics[state.sort];return x==null?(y==null?0:1):y==null?-1:(state.direction==='desc'?y-x:x-y);});}
 function paint(){
  sync();save();if(!payload)return;
  const selection=JSON.stringify([state.market,state.accounts,state.groups,state.since,state.until,state.grain,state.search]);
  if(!computed||computed.payload!==payload||computed.selection!==selection){
  const search=String(state.search).trim().toLowerCase();const input=search?rows.filter(r=>[r.campaign_name,r.ad_name,r.adset_name].some(n=>String(n??'').toLowerCase().includes(search))):rows;
  const options={market:state.market,accounts:state.accounts,since:state.since,until:state.until,groups:state.groups};
  const result=model.aggregate(input,{...options,grain:'total'});
  const periods=state.grain==='total'?[]:model.aggregate(input,{...options,grain:state.grain}).parents;
  const periodIndex=new Map();for(const p of periods){const tuple=JSON.parse(p.key);tuple[tuple.length-1]='total';const key=JSON.stringify(tuple);if(!periodIndex.has(key))periodIndex.set(key,new Map());for(const c of p.children){const variants=periodIndex.get(key);if(!variants.has(c.variant))variants.set(c.variant,[]);variants.get(c.variant).push({...c,period:p.period.since+' – '+p.period.until});}}
  const concepts=result.parents.map(parent=>({...parent,concept:parent.concept+' · '+(Object.keys(ACCOUNTS).find(k=>ACCOUNTS[k]===parent.account_id)||parent.account_id),variants:parent.children.map(child=>({...child,periods:(periodIndex.get(parent.key)?.get(child.variant)||[]).sort((a,b)=>a.period.localeCompare(b.period))}))}));
  computed={payload,selection,concepts,missingClicks:result.parents.some(p=>p.metrics.clicks===null),unmapped:result.coverage.exceptions.length>0};
  }
  const {concepts,missingClicks,unmapped}=computed;
  sourceNodes.clear();sourceSerial=0;
  const line=(node,label,level,key,children)=>{const sourceId=String(++sourceSerial);sourceNodes.set(sourceId,node);return `<tr class="ce-level-${level}"><th scope="row">${children?`<button type="button" data-ce-expand="${esc(key)}" aria-expanded="${expanded.has(key)}">${expanded.has(key)?'−':'+'} ${esc(label)}</button>`:esc(label)}<details class="ce-row-sources" data-ce-sources="${sourceId}"><summary aria-label="Original sources for ${esc(label)}">Original sources</summary><div></div></details></th>${columns.map(([k])=>`<td data-metric="${k}" data-value="${node.metrics[k]??''}">${format(k,node.metrics[k])}</td>`).join('')}</tr>`;};
  let html='';for(const concept of sort(concepts)){const key=concept.key;html+=line(concept,concept.concept,0,key,true);if(expanded.has(key))for(const variant of sort(concept.variants)){const vk=key+'|'+variant.key;html+=line(variant,variant.concept+' '+variant.variant,1,vk,state.grain!=='total');if(expanded.has(vk)&&state.grain!=='total')for(const period of variant.periods)html+=line(period,period.period,2,'',false);}}
  el('ce-table').querySelector('tbody').innerHTML=html||'<tr><td colspan="8">No matching creative facts. None means no accounts/groups selected.</td></tr>';
  panel.querySelectorAll('[data-ce-column]').forEach(th=>th.setAttribute('aria-sort',th.dataset.ceColumn===state.sort?(state.direction==='desc'?'descending':'ascending'):'none'));
  el('ce-notice').textContent=['Creative totals are daily-derived. Purchases are Meta attributed purchases, not deduplicated orders. Parent and child rows are alternative views, not additive.',missingClicks?'CTR (all clicks) unavailable where legacy facts lack all-clicks. Link clicks are never substituted.':'CTR uses all clicks.',unmapped?'Naming exceptions retained under their original source names; explicit mapping is required.':'',...(payload.warnings||[]).map(w=>typeof w==='string'?w:JSON.stringify(w))].filter(Boolean).join(' ');
  el('ce-status').textContent=`${payload.range?'Data through '+payload.range.until:'No observed creative facts; actual coverage unavailable'} · Last refresh ${payload.generated_at} · ${currency}${error?' · Refresh failed; previous snapshot retained.':''}`;
  el('ce-provenance').querySelector('pre').textContent=JSON.stringify({range:payload.range,requested_range:payload.requested_range,generation_id:payload.generation_id,account_coverage:payload.account_coverage,source_extractions:payload.source_extractions},null,2);
 }
 async function load(force=false){if(pending&&!force)return pending;if(payload&&!force){paint();return;}const token=++sequence;error='';el('ce-status').textContent=payload?`Refreshing · prior snapshot ${payload.generated_at}`:'Loading creative history…';
  const task=(async()=>{try{const response=await fetcher('/api/glv-meta-ads-v2/creative-eval?currency='+encodeURIComponent(currency),{cache:'no-store',credentials:'same-origin'});if(!response.ok)throw new Error('Creative history unavailable');const next=await response.json();const decoded=decode(next,currency);if(token!==sequence)return;payload=next;rows=decoded;if(!validRange({since:state.since,until:state.until})||state.since<(next.range||next.requested_range).since||state.until>(next.range||next.requested_range).until){state.since=(next.range||next.requested_range).since;state.until=(next.range||next.requested_range).until;}paint();}catch(e){if(token!==sequence)return;error='Refresh unavailable';if(payload)paint();else el('ce-status').textContent='Creative history unavailable. Use Refresh data to retry.';}finally{if(token===sequence)pending=null;}})();pending=task;return task;
 }
 panel.addEventListener('click',event=>{const target=event.target.closest('button');if(!target)return;for(const kind of ['accounts','groups']){const value=target.dataset[kind==='accounts'?'ceAccounts':'ceGroups'];if(value){state[kind]=value==='none'?[]:kind==='accounts'?['TUC','TGLV']:['BAU','WL','Promo'];paint();return;}}if(target.dataset.ceSort){const key=target.dataset.ceSort;state.direction=lastSortClick===key&&state.direction==='desc'?'asc':'desc';state.sort=key;lastSortClick=key;paint();}if(target.dataset.ceExpand){const key=target.dataset.ceExpand;expanded.has(key)?expanded.delete(key):expanded.add(key);paint();panel.querySelectorAll('[data-ce-expand]').forEach(b=>{if(b.dataset.ceExpand===key)b.focus();});}});
 panel.addEventListener('change',event=>{const target=event.target;for(const kind of ['accounts','groups']){const value=target.dataset[kind==='accounts'?'ceAccounts':'ceGroups'];if(value){state[kind]=target.checked?[...new Set([...state[kind],value])]:state[kind].filter(v=>v!==value);paint();return;}}if(target.id==='ce-market')state.market=target.value;if(target.id==='ce-grain')state.grain=target.value;if(target.id==='ce-from'||target.id==='ce-to'){const range={since:el('ce-from').value,until:el('ce-to').value};if(!validRange(range)||!payload||range.since<(payload.range||payload.requested_range).since||range.until>(payload.range||payload.requested_range).until){el('ce-date-error').textContent='Choose a valid From / To range within loaded coverage.';return;}state.since=range.since;state.until=range.until;el('ce-date-error').textContent='';}paint();});
 el('ce-search').addEventListener('input',()=>{state.search=el('ce-search').value;paint();});sync();
 return {load,refresh:()=>load(true),getState:()=>structuredClone(state)};
}
return {decode,mount,periodChildren};
});
