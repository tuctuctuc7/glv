/* Independent concept history: no global date/filter dependency. */
let conceptPayload=null,conceptError='',conceptSequence=0,conceptSelection=null,conceptSort={key:null,direction:'desc'};
try{const saved=JSON.parse(sessionStorage.getItem('glv-mad-v2-concept-selection-'+reportAccount+''));if(Array.isArray(saved)&&saved.every(id=>typeof id==='string'))conceptSelection=saved;}catch{}
const conceptColumns=[['spend',moneyLabel('Spend · CZK')],['purchases','Purchases'],['roas','ROAS'],['revenue',moneyLabel('Revenue · CZK')],['ctr','CTR'],['landing_page_views','LP Views'],['costLP',moneyLabel('Cost / LP · CZK')],['lpCheckout','LP → Checkout'],['checkoutPurchase','Checkout → Purchase'],['cvr','CVR']];
async function loadPromoConcepts(){
  const sequence=++conceptSequence;
  try{const data=await apiFetch('promo_concepts');if(sequence!==conceptSequence)return;if(!PromoFormat.validConceptPayload(data))throw new Error('Refresh required: concept schema unavailable');conceptPayload=data;conceptError='';conceptSelection=PromoConcepts.selection(data.rows,conceptSelection);renderPromoConcepts();}
  catch(error){if(sequence!==conceptSequence)return;conceptError=error.message;renderPromoConcepts();}
}
function refreshPromoConceptHistory(){responseCache.invalidate(apiUrl('promo_formats'));return Promise.all([loadPromoConcepts(),loadPromoFormats()]);}
function chooseConceptCampaigns(ids){conceptSelection=ids;try{sessionStorage.setItem('glv-mad-v2-concept-selection-'+reportAccount+'',JSON.stringify(ids));}catch{}renderPromoConcepts();}
function renderPromoConcepts(){
  const section=document.getElementById('promo-concept-section'),body=section.querySelector('tbody'),status=document.getElementById('promo-concept-status');body.replaceChildren();
  const head=section.querySelector('thead tr');
  head.innerHTML='<th scope="col">Concept</th>'+conceptColumns.map(([key,label])=>`<th scope="col" aria-sort="${conceptSort.key===key?(conceptSort.direction==='desc'?'descending':'ascending'):'none'}"><button type="button" data-sort="${key}">${label}</button></th>`).join('');
  head.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{conceptSort={key:b.dataset.sort,direction:conceptSort.key===b.dataset.sort&&conceptSort.direction==='desc'?'asc':'desc'};renderPromoConcepts();const target=section.querySelector(`[data-sort="${b.dataset.sort}"]`);target.focus({preventScroll:true});target.scrollIntoView({block:'nearest',inline:'nearest'});}));
  status.dataset.noticeSeverity=conceptError?'critical':'info';
  if(!conceptPayload){status.textContent=conceptError?`Concept data unavailable — ${conceptError}`:'Loading concept facts…';return;}
  const campaigns=PromoConcepts.campaigns(conceptPayload.rows),selected=conceptSelection||[];
  document.getElementById('promo-concept-range').textContent=`${conceptPayload.range.since} → ${conceptPayload.range.until} · Independent history · ${reportCurrency}`;
  const filter=document.getElementById('promo-concept-campaigns');
  if(!filter.children.length)filter.innerHTML=tabFilterMarkup('promo-concept','Campaign name');
  const choices=document.getElementById('filter-options-promo-concept'),focused=document.activeElement?.value;
  choices.innerHTML=campaigns.map(c=>`<label class="filter-option" title="${escapeHtml(c.name)}"><input type="checkbox" value="${escapeHtml(c.id)}" ${selected.includes(c.id)?'checked':''} onchange="onFilterChange('promo-concept')"><span class="camp-name">${escapeHtml(c.name)}</span></label>`).join('');
  filterSearch('promo-concept',filter.querySelector('.filter-search').value);
  if(focused)Array.from(choices.querySelectorAll('input')).find(input=>input.value===focused)?.focus({preventScroll:true});
  document.getElementById('filter-label-promo-concept').textContent=selected.length===1?(campaigns.find(c=>c.id===selected[0])?.name||'1 selected'):selected.length?`${selected.length} selected`:'None';
  let rows=PromoConcepts.aggregate(conceptPayload.rows,selected);if(conceptSort.key)rows=PromoConcepts.sort(rows,conceptSort.key,conceptSort.direction);
  const missing=selected.filter(id=>!campaigns.some(c=>c.id===id)).length,warnings=rows.filter(r=>r.warning&&!r.is_ghost).length;
  const ghosts=rows.filter(r=>r.is_ghost).length,visibleGhosts=rows.filter(r=>r.is_ghost&&PromoFormat.hasFinancialContribution(r)).length;
  status.textContent=!rows.length?(selected.length?'No activity for selected campaigns.':'No campaigns selected.'):`${rows.length-ghosts} concepts · ${warnings?`${warnings} unmapped/conflicting full-name groups retained in totals.`:'Carryover purchases included.'}`;
  if(ghosts)status.textContent+=' Small or unpaired Ghost adjustments may be hidden; signed residuals remain in totals.';
  if(visibleGhosts)status.textContent+=' Ghost creative — pending Meta reconciliation. Negative values are signed adjustments, not observed concepts.';
  if(missing)status.textContent+=` ${missing} selected campaign IDs unavailable; selection retained.`;
  const freshnessWarning=promoHistoryWarning(conceptPayload,conceptError);
  status.dataset.noticeSeverity=missing?'critical':MadNoticePolicy.freshness(freshnessWarning);
  if(freshnessWarning)status.textContent=freshnessWarning+' '+status.textContent;
  status.classList.toggle('format-warning',Boolean(freshnessWarning));
  const percent=n=>n===null?'—':n.toFixed(2)+'%',number=n=>n===null?'—':n.toLocaleString('en-US',{maximumFractionDigits:2});
  const total=PromoConcepts.total(rows,conceptPayload.rows.filter(r=>PromoConcepts.eligible(r)&&selected.includes(r.campaign_id)));
  const visibleRows=rows.filter(row=>!row.is_ghost||PromoFormat.hasFinancialContribution(row));
  for(const row of total?[total,...visibleRows]:visibleRows){const tr=document.createElement('tr');if(row===total)tr.className='subtotal-row';else if(row.is_ghost)tr.className='ghost-row';tr.innerHTML=(row===total?'<td><strong>Total</strong></td>':`<td title="${escapeHtml(row.campaign_name+' · '+row.campaign_id+(row.warning?' · '+row.warning:''))}" aria-label="${escapeHtml(row.label+' · '+row.campaign_name+' · '+row.campaign_id+(row.warning?' · '+row.warning:''))}"><strong>${escapeHtml(row.label)}</strong></td>`)+conceptColumns.map(([key])=>{let value=['ctr','lpCheckout','checkoutPurchase','cvr'].includes(key)?percent(row[key]):key==='roas'?(row[key]===null?'—':row[key].toFixed(2)+'x'):number(row[key]);if(key==='spend'||key==='purchases')value+=`<small>${percent(row[key==='spend'?'spendShare':'purchaseShare'])} share</small>`;return `<td>${value}</td>`;}).join('');body.append(tr);}
}
