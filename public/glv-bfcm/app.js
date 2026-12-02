(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const absolute = ['spend', 'purchases', 'revenue', 'impressions', 'clicks', 'lpv', 'ad_count'];
  const metrics = [['spend', 'Spend · CZK'], ['purchases', 'Purchases'], ['roas', 'ROAS'], ['ctr', 'CTR · %'], ['cpm', 'CPM · CZK'], ['cost_lpv', 'Cost / LPV · CZK'], ['cvr', 'CVR · %']];
  let data = null, view = 'concept';
  const START='2026-11-25', END='2026-11-30';
  let selectedRange={since:START,until:END};
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  // Keep the native input as the sole value/validation/picker authority.
  function syncDateLabels() {
    for (const id of ['range-from','range-to']) {
      const input=$(id);
      input.previousElementSibling.textContent=validDate(input.value)
        ? new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'}).format(new Date(`${input.value}T12:00:00Z`))
        : 'Choose date';
    }
  }
  for (const id of ['range-from','range-to']) {
    $(id).addEventListener('input',syncDateLabels);
    $(id).addEventListener('change',syncDateLabels);
  }
  function clearScope() { data=null; $('rows').replaceChildren(); $('kpis').replaceChildren(); $('context').textContent='Selected period awaiting source · Europe/Prague · CZK'; $('count').textContent='Waiting for source'; $('period-badge').textContent='Selected period'; }
  function range() {
    const today=END;
    syncDateLabels();
    const since=$('range-from').value, until=$('range-to').value;
    if(!validDate(since)||!validDate(until)||since<'2026-11-25'||since>until||until>today) throw new Error('Choose a valid inclusive range from 25 Nov 2026 through 30 Nov 2026');
    return {since,until,today,daily:$('daily-breakdown').checked};
  }
  let sortState = BfcmSort.initial(), periodSort={...BfcmSort.initial(),group:'private'};
  const periods=[{key:'private',label:'Private',since:START,until:'2026-11-26'},{key:'public',label:'Public',since:'2026-11-27',until:END}];
  let selectedCampaigns = new Set(), selectionMode = 'all', campaignInventory = [];
  const isBfcm = name => /(?:^|[^a-z0-9])promo[\s_-]+bfcm(?:$|[^a-z0-9])/i.test(String(name || ''));
  function closeCampaigns(restoreFocus = false) {
    $('campaign-popover').hidden = true;
    $('campaign-trigger').setAttribute('aria-expanded', 'false');
    if (restoreFocus) $('campaign-trigger').focus();
  }
  function updateCampaignLabel() {
    const count = selectedCampaigns.size;
    $('campaign-trigger').textContent = !count ? 'None selected' : count === campaignInventory.length ? `All BFCM campaigns (${count})` : `${count} selected`;
    $('campaign-options').querySelectorAll('input').forEach(input => { input.checked = selectedCampaigns.has(input.value); });
  }
  function buildCampaignOptions() {
    $('campaign-options').replaceChildren(...data.campaigns.map(c => {
      const label = node('label'), input = node('input');
      input.type = 'checkbox'; input.value = String(c.id); input.checked = selectedCampaigns.has(input.value);
      input.addEventListener('change', () => {
        if (input.checked) selectedCampaigns.add(input.value); else selectedCampaigns.delete(input.value);
        selectionMode = selectedCampaigns.size > 0 && selectedCampaigns.size === campaignInventory.length ? 'all' : 'subset';
        updateCampaignLabel(); render();
      });
      label.append(input, node('span', c.name)); return label;
    }));
    updateCampaignLabel();
  }
  const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const empty = () => Object.fromEntries(absolute.map(key => [key, 0]));
  const add = (target, row) => absolute.forEach(key => { target[key] += number(row[key]); });
  const divide = (a, b, scale = 1) => b > 0 ? a / b * scale : null;
  function ratios(row) {
    return {...row, roas: divide(row.revenue, row.spend), ctr: divide(row.clicks, row.impressions, 100), cpm: divide(row.spend, row.impressions, 1000), cost_lpv: divide(row.spend, row.lpv), cvr: divide(row.purchases, row.lpv, 100)};
  }
  function format(value, key) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    return new Intl.NumberFormat('en-GB', {maximumFractionDigits: 2, minimumFractionDigits: key === 'purchases' ? 0 : 2}).format(value) + (key === 'roas' ? '×' : ['ctr', 'cvr'].includes(key) ? '%' : '');
  }
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function render() {
    if (!data) return;
    $('context').textContent=`${selectedRange.since} – ${selectedRange.until} · Frozen report: ${START} – ${END} · Europe/Prague · CZK`;
    $('period-badge').textContent='Frozen report';
    setupSort();
    const query = $('search').value.trim().toLocaleLowerCase();
    const campaignMap = new Map(data.campaigns.map(c => [String(c.id), c]));
    const campaignName = row => String(campaignMap.get(String(row.campaign_id))?.name || row.campaign_name || row.campaign_id || 'Unknown campaign');
    const {since,until}=selectedRange;
    const daily=$('daily-breakdown').checked;
    const filtered = data.daily_rows.filter(row => row.date>=since && row.date<=until && selectedCampaigns.has(String(row.campaign_id)) && (!query || `${row.concept || ''} ${campaignName(row)}`.toLocaleLowerCase().includes(query)));
    const groups = new Map(), totals = empty();
    const getGroup = (key, label, subtitle = '') => {
      if (!groups.has(key)) groups.set(key, {...empty(), label, subtitle, days:new Map(),private:empty(),public:empty()});
      return groups.get(key);
    };
    if (view === 'campaign') data.campaigns.forEach(c => {
      if (selectedCampaigns.has(String(c.id)) && (!query || String(c.name).toLocaleLowerCase().includes(query) || filtered.some(r => String(r.campaign_id) === String(c.id)))) getGroup(String(c.id), String(c.name), c.effective_status || c.status || '');
    });
    filtered.forEach(row => {
      add(totals, row);
      const concept = String(row.concept || 'Unclassified');
      const key = view === 'campaign' ? String(row.campaign_id) : view === 'detail' ? JSON.stringify([String(row.campaign_id), concept]) : concept;
      const label = view === 'campaign' ? campaignName(row) : concept;
      const subtitle = view === 'detail' ? campaignName(row) : '';
      const group=getGroup(key, label, subtitle); add(group, row);
      add(group[row.date<='2026-11-26'?'private':'public'],row);
      if(data.daily_breakdown) { if(!group.days.has(row.date)) group.days.set(row.date,empty()); add(group.days.get(row.date),row); }
    });
    const totalRatios = ratios(totals);
    $('kpis').replaceChildren(...metrics.map(([key, title]) => {
      const card = node('div', undefined, 'kpi');
      card.append(node('span', title), node('strong', format(totalRatios[key], key)));
      return card;
    }));
    const result = [...groups.values()].map(row=>({...ratios(row),private:ratios(row.private),public:ratios(row.public)})).sort(view==='periods' ? (a,b)=>BfcmSort.compare(periodSort)({...a[periodSort.group],label:a.label},{...b[periodSort.group],label:b.label}) : BfcmSort.compare(sortState));
    const dates=[];
    if(daily) for(let date=since;date<=until;) { dates.push(date); const next=new Date(`${date}T12:00:00Z`);next.setUTCDate(next.getUTCDate()+1);date=next.toISOString().slice(0,10); }
    const tableRow=(row, daily=false) => {
      const tr=node('tr',undefined,daily?'daily-row':'parent-row'), label=node('th'); label.scope='row';
      if(daily) {tr.dataset.date=row.date;label.setAttribute('aria-label',`${row.parent} · ${row.date}`);}
      label.append(node('span',row.label,'row-name'));
      if(row.subtitle) label.append(node('small',row.subtitle));
      tr.append(label,...(view==='periods'?periods.map(period=>row[period.key]||ratios(empty())):[row]).flatMap(values=>metrics.map(([key])=>node('td',format(values[key],key),key==='purchases'?'purchases':''))));
      return tr;
    };
    $('rows').replaceChildren(...result.flatMap(row=>[tableRow(row),...dates.map(date=>tableRow({...ratios(row.days.get(date)||empty()),[date<='2026-11-26'?'private':'public']:ratios(row.days.get(date)||empty()),date,label:date,parent:row.label},true))]));
    if (!result.length) { const tr = node('tr'), td = node('td', 'No results for this scope. Try another campaign or search.', 'empty'); td.colSpan = view==='periods'?15:8; tr.append(td); $('rows').append(tr); }
    $('dimension').textContent = view === 'campaign' ? 'Campaign' : view === 'detail' ? 'Concept / campaign' : 'Concept';
    $('count').textContent = `${result.length} ${view === 'campaign' ? 'campaigns' : 'rows'} · ${selectedCampaigns.size !== data.campaigns.length || query ? 'Filtered totals' : 'All BFCM campaigns'}`;
    document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === view)));
  }
  function updateSort() {
    const state=view==='periods'?periodSort:sortState;
    document.querySelectorAll('[data-sort]').forEach(button => {
      const active=button.dataset.sort===state.key && (view!=='periods'||button.dataset.group===state.group);
      button.closest('th').setAttribute('aria-sort',active?(state.direction==='desc'?'descending':'ascending'):'none');
      button.querySelector('.sort-arrow').textContent=active?(state.direction==='desc'?'↓':'↑'):'↕';
      button.setAttribute('aria-label',`Sort ${button.dataset.group||''} ${button.dataset.title} ${active&&state.clickedKey===state.key&&state.direction==='desc'?'low to high':'high to low'}`);
    });
    $('sort-status').textContent=`${view==='periods'?state.group+' · ':''}${metrics.find(([key])=>key===state.key)[1].split(' · ')[0]} ${state.direction==='desc'?'↓':'↑'}`;
  }
  function setupSort() {
    const grouped=view==='periods',thead=document.querySelector('thead'),top=node('tr'),bottom=node('tr');
    const focused=thead.contains(document.activeElement)&&document.activeElement.matches('[data-sort]')
      ? {key:document.activeElement.dataset.sort,group:document.activeElement.dataset.group} : null;
    const table=document.querySelector('table');
    table.classList.toggle('period-table',grouped);
    table.querySelector('colgroup')?.remove();
    if(grouped){const columns=node('colgroup');for(let i=0;i<15;i++){const col=node('col');col.style.width=i===0?'var(--concept-width,260px)':'114px';columns.append(col);}table.prepend(columns);}
    const dimension=node('th',view==='campaign'?'Campaign':view==='detail'?'Concept / campaign':'Concept');
    dimension.id='dimension';dimension.scope='col';if(grouped)dimension.rowSpan=2;top.append(dimension);
    for(const period of grouped?periods:[{key:''}]) {
      if(grouped){
        const header=node('th'),periodLabel=node('div',period.label,'period-label');header.scope='colgroup';header.colSpan=7;header.append(periodLabel);
        periodLabel.append(node('small',`${period.since} – ${period.until}`));
        const since=selectedRange.since>period.since?selectedRange.since:period.since,until=selectedRange.until<period.until?selectedRange.until:period.until;
        periodLabel.append(node('small',since>until?'No selected dates':since!==period.since||until!==period.until?`Selected ${since} – ${until} · narrowed`:'Full period'));
        top.append(header);
      }
      metrics.forEach(([key,title])=>{
        const th=node('th');th.scope='col';
        const button=node('button',undefined,'metric-sort');button.type='button';button.dataset.sort=key;button.dataset.title=title;button.dataset.group=period.key;
        const [label,unit]=title.split(' · '),text=node('span',label,'sort-label');if(unit)text.append(node('small',unit));
        const arrow=node('span',undefined,'sort-arrow');arrow.setAttribute('aria-hidden','true');button.append(text,arrow);th.append(button);(grouped?bottom:top).append(th);
        button.addEventListener('click',()=>{
          if(grouped)periodSort={...BfcmSort.next(periodSort.group===period.key?periodSort:BfcmSort.initial(),key),group:period.key};
          else sortState=BfcmSort.next(sortState,key);
          render();
        });
      });
    }
    thead.replaceChildren(top,...(grouped?[bottom]:[]));updateSort();
    if(focused)[...thead.querySelectorAll('[data-sort]')].find(button=>button.dataset.sort===focused.key&&button.dataset.group===focused.group)?.focus({preventScroll:true});
  }
  const snapshotNotice = () => data ? `Frozen ${data.frozen_at} · Original snapshot ${data.generated_at}` : 'Loading frozen performance…';
  async function load() {
    try {
      const response=await fetch('/api/glv-bfcm/data',{credentials:'same-origin',cache:'no-store'});
      if(response.status===401){window.location.assign('/glv-meta-ads/login.html?next=%2Fglv-bfcm');return;}
      if(!response.ok)throw new Error(`Request failed (${response.status})`);
      const incoming=await response.json();
      if(!Array.isArray(incoming.rows)||!Array.isArray(incoming.campaigns)||incoming.currency!=='CZK')throw new Error('Unexpected source data');
      if(incoming.account_id!=='act_359758259164738'||incoming.schema_version!=='glv-bfcm/frozen-v1'||incoming.reporting_period!=='frozen'||incoming.since!==START||incoming.until!==END||incoming.date!==END||incoming.timezone!=='Europe/Prague'||incoming.daily_breakdown!==true||incoming.partial_day!==false||!Array.isArray(incoming.daily_rows)||incoming.daily_rows.some(row=>!validDate(row.date)||row.date<START||row.date>END))throw new Error('Unexpected frozen snapshot identity');
      if(!['generated_at','frozen_at'].every(key=>typeof incoming[key]==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(incoming[key]) && validDate(incoming[key].slice(0,10)) && Number.isFinite(Date.parse(incoming[key]))))throw new Error('Invalid snapshot timestamp');
      const campaigns=incoming.campaigns.filter(c=>isBfcm(c.name)),ids=new Set(campaigns.map(c=>String(c.id)));
      const scoped=row=>ids.has(String(row.campaign_id))&&(!row.campaign_name||isBfcm(row.campaign_name));
      data={...incoming,campaigns,rows:incoming.rows.filter(scoped),daily_rows:incoming.daily_rows.filter(scoped)};
      campaignInventory=campaigns;
      selectedCampaigns=selectionMode==='all'?new Set(ids):new Set([...selectedCampaigns].filter(id=>ids.has(id)));buildCampaignOptions();
      $('notice').textContent=snapshotNotice();
      $('provenance').textContent=`Meta Ads · ${campaigns.length} BFCM Promo campaigns`;render();
    } catch(error) {
      clearScope();$('period-badge').textContent='Frozen report';
      $('notice').className='error';$('notice').textContent=`${error.message}. No data loaded. Reload the page to retry.`;
    }
  }
  $('range-form').noValidate=true;
  $('range-form').addEventListener('submit',event=>event.preventDefault());
  for (const id of ['range-from','range-to']) {
    $(id).addEventListener('change',()=>{try { selectedRange=range(); if(!data)return; $('notice').className=''; $('notice').textContent=snapshotNotice(); render(); } catch(error) { $('notice').className='error'; $('notice').textContent=error.message+'. Showing the last valid selected range.'; }});
  }
  $('daily-breakdown').addEventListener('change',render);
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => { view = button.dataset.view; render(); }));
  $('campaign-trigger').addEventListener('click', () => {
    const open = $('campaign-popover').hidden;
    $('campaign-popover').hidden = !open;
    $('campaign-trigger').setAttribute('aria-expanded', String(open));
  });
  ['none', 'all'].forEach(action => $('campaign-' + action).addEventListener('click', () => {
    selectionMode = action === 'all' ? 'all' : 'subset';
    selectedCampaigns = new Set(action === 'all' ? campaignInventory.map(c => String(c.id)) : []);
    updateCampaignLabel(); render();
  }));
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('campaign-popover').hidden) { event.preventDefault(); closeCampaigns(true); } });
  document.addEventListener('click', event => { if (!$('campaign-picker').contains(event.target)) closeCampaigns(); });
  $('search').addEventListener('input', render);
  syncDateLabels();
  setupSort();
  load();
})();
