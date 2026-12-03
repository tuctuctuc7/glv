/* Native Promo format view. All facts arrive through the protected shared API. */
let promoFormatPayload = null;
let promoFormatError = '';
const PROMO_FORMAT_CHART_KEYS = ['promo-format-spend','promo-format-purchases'];
function promoFormatRows() {
  if (!promoFormatPayload) return [];
  return promoFormatPayload.rows;
}
let promoFormatSequence=0;
function promoFormatHistory() {
  responseCache.invalidate('/api/glv-meta-ads/fb-data?type=promo_formats&date_preset=promo_history');
  return loadPromoFormats();
}
async function loadPromoFormats() {
  const sequence=++promoFormatSequence;
  try {
    const data=await apiFetch('promo_formats');
    if(sequence!==promoFormatSequence)return;
    if (!PromoFormat.validPayload(data)) throw new Error('Refresh required: format schema unavailable');
    if(promoFormatPayload===data&&!promoFormatError)return;
    promoFormatPayload=data;promoFormatError='';
  } catch (error) {
    if(sequence!==promoFormatSequence)return;
    promoFormatError=error.message;
  }
  refreshPromoFormats();
}
function refreshPromoFormats() {
  const section=document.getElementById('promo-format-section');if(!section)return;
  PROMO_FORMAT_CHART_KEYS.forEach(key=>{if(charts[key]){charts[key].destroy();delete charts[key];}});
  const status=document.getElementById('promo-format-status');status.hidden=false;status.dataset.noticeSeverity=promoFormatError?'critical':'info';
  document.getElementById('promo-format-summary').textContent='';
  const body=document.querySelector('#promo-format-table tbody');body.innerHTML='';
  const unknown=document.getElementById('promo-format-unknown');unknown.innerHTML='';unknown.hidden=true;
  const chartGrid=section.querySelector('.promo-format-grid');
  const rows=promoFormatRows(), allPeriods=PromoFormat.promoMix(rows);
  // Display delivery-positive periods consistently; raw carryover is not reassigned.
  const periods=allPeriods.filter(period=>period.delivery_observed||period.total.impressions>0||PromoFormat.hasFinancialContribution(period.formats.Ghost));
  const omitted=allPeriods.length-periods.length;
  section.style.setProperty('--promo-plot-min-width',`${72+periods.length*64}px`);
  chartGrid.hidden=!periods.length;
  section.querySelector('.promo-format-table-wrap').hidden=!periods.length;
  status.classList.toggle('format-warning',Boolean(promoFormatError));
  if(!promoFormatPayload){status.textContent=promoFormatError?`Format data unavailable — ${promoFormatError}`:'Loading ad-level format facts…';return;}
  const range=promoFormatPayload.range;
  const freshnessWarning=promoHistoryWarning(promoFormatPayload,promoFormatError);
  status.dataset.noticeSeverity=MadNoticePolicy.freshness(freshnessWarning);
  document.getElementById('promo-format-range').textContent=`${range.since} → ${range.until} · By promo · independent history`;
  if(!periods.length){status.textContent=(freshnessWarning?freshnessWarning+' ':'')+'No Promo ad activity in this history range.';status.classList.toggle('format-warning',Boolean(freshnessWarning));return;}
  const unknownRows=rows.filter(row=>row.format==='Unknown');
  const unknownCount=new Set(unknownRows.map(row=>row.ad_id)).size;
  if(unknownCount)status.dataset.noticeSeverity='critical';
  const ghostCount=periods.filter(p=>PromoFormat.hasFinancialContribution(p.formats.Ghost)).length;
  status.textContent=unknownCount?`Unknown: ${unknownCount} ads retained in totals and shares. Review unmapped or conflicting labels below.`:`All ${new Set(rows.filter(row=>!row.is_ghost).map(row=>row.ad_id)).size} activity-bearing ads classified. Carryover purchases included.`;
  if(rows.some(row=>row.is_ghost))status.textContent+=' Small or unpaired Ghost adjustments may be hidden; signed residuals remain in totals.';
  if(ghostCount)status.textContent+=' Ghost creative — pending Meta reconciliation. Signed campaign/day residuals; negative values are reconciliation adjustments, not observed creatives, concepts or assets.';
  if(freshnessWarning)status.textContent=freshnessWarning+' '+status.textContent;
  status.classList.toggle('format-warning',unknownCount>0||Boolean(freshnessWarning));
  status.hidden=false;
  document.getElementById('promo-format-summary').textContent=(unknownCount||freshnessWarning?'':status.textContent+' ')+(omitted?`${omitted} no-delivery periods hidden from both charts and table; their carryover remains in raw history, not reassigned.`:'');
  const formats=PromoFormat.FORMATS.filter(format=>(format!=='Unknown'||unknownCount)&&(format!=='Ghost'||ghostCount));
  const formatLabel=format=>format==='Ghost'?'Ghost creative — pending Meta reconciliation':format;
  const percent=value=>value===null?'—':value.toFixed(1)+'%';
  const value=(key,n)=>n===null?'—':formatChartVal(key,n);
  for(const period of periods) {
    const renderRow=(format,data,total=false)=>`<tr class="${total?'subtotal-row':format==='Ghost'?'child-row ghost-row':'child-row'}"><td>${escapeHtml(period.label)}</td><td>${total?'Total':`<span class="format-dot" style="background:${PromoFormat.COLORS[format]}"></span>${formatLabel(format)}`}</td><td title="${format==='Ghost'?'Reconciliation adjustment; no source asset':data.asset_status==='partial'?'Known source references only; inventory partial / aliases unresolved':data.asset_status==='configured'?'Unique currently configured source references, not historical delivery':data.asset_status==='not_applicable'?'Unknown is an ad-classification diagnostic; known media are counted by actual kind':'Source inventory unavailable'}">${data.assets===null?'—':data.assets+(data.asset_status==='partial'?' known':'')}</td><td>${escapeHtml(value('spend',data.spend))}</td><td>${percent(data.spendShare)}</td><td>${escapeHtml(value('purchases',data.purchases))}</td><td>${percent(data.purchaseShare)}</td><td>${escapeHtml(value('revenue',data.revenue))}</td><td>${escapeHtml(value('roas',data.roas))}</td><td>${escapeHtml(value('cpa',data.cpa))}</td></tr>`;
    body.insertAdjacentHTML('beforeend',renderRow('Total',period.total,true)+formats.filter(format=>(format!=='Unknown'||period.formats.Unknown.ads)&&(format!=='Ghost'||PromoFormat.hasFinancialContribution(period.formats.Ghost))).map(format=>renderRow(format,period.formats[format])).join(''));
  }
  if(unknownCount){
    const ads=new Map();
    for(const row of unknownRows){const key=row.ad_id;const current=ads.get(key)||{...row,spend:0,purchases:0};current.spend+=row.spend;current.purchases+=row.purchases;ads.set(key,current);}
    unknown.hidden=false;
    unknown.innerHTML=`<summary>Review ${unknownCount} Unknown ads</summary><div class="data-table-wrap"><table class="data-table"><caption class="sr-only">Unmapped or conflicting Promo ads retained in this view</caption><thead><tr><th scope="col">Ad / ID</th><th scope="col">Current ad set</th><th scope="col">Campaign</th><th scope="col">Reason</th><th scope="col">Spend</th><th scope="col">Purchases</th></tr></thead><tbody>${[...ads.values()].map(row=>`<tr><td title="${escapeHtml(row.ad_name)}">${escapeHtml(row.ad_name)} · ${escapeHtml(row.ad_id)}</td><td title="${escapeHtml(row.adset_name)}">${escapeHtml(row.adset_name)}</td><td title="${escapeHtml(row.campaign_name)}">${escapeHtml(row.campaign_name)}</td><td>${escapeHtml(row.reason.replaceAll('_',' '))}</td><td>${escapeHtml(value('spend',row.spend))}</td><td>${escapeHtml(value('purchases',row.purchases))}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const percentLabels={id:'promoFormatLabels',afterDatasetsDraw(chart){
    const {ctx}=chart;ctx.save();ctx.font='700 11px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff';
    chart.data.datasets.forEach((dataset,index)=>{if(!chart.isDatasetVisible(index))return;chart.getDatasetMeta(index).data.forEach((bar,i)=>{const n=dataset.data[i];if(n===null||n<6)return;const text=percent(n);if(ctx.measureText(text).width+4>bar.width)return;ctx.fillText(text,bar.x,(bar.y+bar.base)/2);});});ctx.restore();
  }};
  for(const [key,metric,title] of [['promo-format-spend','spendShare','Spend share'],['promo-format-purchases','purchaseShare','Purchase share']]){
    // Fixed presentation domain; signed facts remain intact in tables/tooltips.
    const min=0,max=100;
    const canvas=document.getElementById('chart-'+key);
    const chart=charts[key]=new Chart(canvas.getContext('2d'),{
      type:'bar',data:{labels:periods.map(period=>period.label),datasets:formats.map(format=>({label:formatLabel(format),data:periods.map(period=>format==='Ghost'&&!PromoFormat.hasFinancialContribution(period.formats.Ghost)?null:period.formats[format][metric]),backgroundColor:PromoFormat.COLORS[format],borderWidth:format==='Ghost'?1:0,borderDash:format==='Ghost'?[4,3]:[],categoryPercentage:0.9,barPercentage:0.9,maxBarThickness:64}))},
      plugins:[percentLabels],options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},
        plugins:{legend:{display:false},tooltip:{callbacks:{label:item=>`${item.dataset.label}: ${percent(item.raw)}`}}},
        scales:{x:{stacked:true,grid:{display:false},ticks:{font:{size:11},autoSkip:false,maxRotation:60}},y:{stacked:true,min,max,title:{display:true,text:title},ticks:{font:{size:11},callback:n=>n+'%'}}}}
    });
    // Keep the legend fixed below the scrollable plot, including on narrow screens.
    const scroller=canvas.closest('.promo-chart-scroll');
    scroller.parentElement.querySelector('.promo-format-legend')?.remove();
    const legend=document.createElement('div');
    legend.className='promo-format-legend';
    legend.setAttribute('role','group');
    legend.setAttribute('aria-label',`${title} legend`);
    chart.data.datasets.forEach((dataset,index)=>{
      const button=document.createElement('button');
      button.type='button';
      button.setAttribute('aria-pressed','true');
      const swatch=document.createElement('span');
      swatch.setAttribute('aria-hidden','true');
      swatch.style.backgroundColor=dataset.backgroundColor;
      button.append(swatch,dataset.label);
      button.addEventListener('click',()=>{
        const visible=!chart.isDatasetVisible(index);
        chart.setDatasetVisibility(index,visible);
        button.setAttribute('aria-pressed',String(visible));
        chart.update();
      });
      legend.append(button);
    });
    scroller.after(legend);
  }
}
