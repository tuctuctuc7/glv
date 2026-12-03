(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else {root.PromoConcepts=factory();document.addEventListener('DOMContentLoaded',root.PromoConcepts.pinHeader,{once:true});}})(globalThis,()=>{
  'use strict';
  const format=typeof module==='object'&&module.exports?require('./promo-format.js'):globalThis.PromoFormat;
  const inputs=['spend','purchases','revenue','impressions','link_clicks','landing_page_views','checkouts'];
  const eligible=r=>/^(TUC|GLV)_\d+_/.test(r.campaign_name)&&r.campaign_name.includes('_CZSK_')&&!r.campaign_name.includes('_US_')&&r.campaign_name.includes('_Promo');
  function identity(name,numberedUgcs=false){
    // One ad-level concept; campaign scope is applied by aggregate below.
    const codes=[...new Set((name.match(/(?<![A-Za-z0-9])(?:CC|PAC)[ _]*\d+(?![A-Za-z0-9])/gi)||[]).map(s=>s.replace(/[ _]/g,'').toUpperCase()))];
    const numbered=[...new Set([...name.matchAll(/(?<![\p{L}\p{N}])AI[-_\s]+(EGC|UGC)[-_\s]+(\d+)(?![\p{L}\p{N}])/giu)]
      .filter(match=>numberedUgcs||match[1].toUpperCase()==='EGC')
      .map(match=>`AI-${match[1].toUpperCase()}_${match[2].replace(/^0+(?=\d)/,'').padStart(2,'0')}`))];
    if(numbered.length){
      if(numbered.length!==1||codes.length)return {label:name,key:'name:'+name,warning:'Conflicting codes — full ad name'};
      return {label:numbered[0],key:'code:'+numbered[0],warning:''};
    }
    if(/(?<![\p{L}\p{N}])AI[ _]+UGC(?![\p{L}\p{N}])/iu.test(name))return {label:'AI UGC Compilation',key:'special:ai-ugc-compilation',warning:''};
    if(/(?<![\p{L}\p{N}])(?:AI[ _]+Cartoon|V[ _]+Cartoon)(?![\p{L}\p{N}])/iu.test(name))return {label:'AI Cartoon (Zlatovlaska)',key:'special:ai-cartoon',warning:''};
    if(/(?<![\p{L}\p{N}])(?:AI[ _]+Studio|V[ _]+Studio)(?![\p{L}\p{N}])/iu.test(name))return {label:'AI Studio',key:'special:ai-studio',warning:''};
    return codes.length===1?{label:codes[0],key:'code:'+codes[0],warning:''}:{label:name,key:'name:'+name,warning:codes.length?'Conflicting codes — full ad name':'Unmapped — full ad name'};
  }
  const ratio=(a,b,scale=1)=>b>0?a/b*scale:null;
  const metrics=(g,totals)=>({...g,spendShare:ratio(g.spend,totals.spend,100),purchaseShare:ratio(g.purchases,totals.purchases,100),roas:ratio(g.revenue,g.spend),ctr:ratio(g.link_clicks,g.impressions,100),costLP:ratio(g.spend,g.landing_page_views),lpCheckout:ratio(g.checkouts,g.landing_page_views,100),checkoutPurchase:ratio(g.purchases,g.checkouts,100),cvr:ratio(g.purchases,g.landing_page_views,100)});
  function total(rows,rawRows=rows){
    if(!rows.length)return null;
    const sum=Object.fromEntries(inputs.map(k=>[k,rows.reduce((s,r)=>s===null||r[k]===null?null:s+r[k],0)]));
    sum.impressions=format.campaignImpressions(rawRows);
    return metrics({label:'Total',...sum},sum);
  }
  function aggregate(rows,selected){
    const groups=new Map(), totals={spend:0,purchases:0};
    for(const r of rows.filter(r=>eligible(r)&&selected.includes(r.campaign_id))){
      // Legacy unnumbered/compilation UGC is a separate naming contract.
      const numberedUgcs=/(?:^|[^A-Za-z0-9])Promo[-_\s]+BF(?:CM)?(?=$|[^A-Za-z0-9])/i.test(r.campaign_name);
      const id=r.is_ghost?{label:r.label,key:'ghost',is_ghost:true,warning:'Signed reconciliation adjustment; not an observed creative or concept'}:identity(r.ad_name,numberedUgcs),key=JSON.stringify([r.campaign_id,id.key]);
      if(!groups.has(key))groups.set(key,{key,...id,campaign_id:r.campaign_id,campaign_name:r.campaign_name,spend_czk:0,revenue_czk:0,...Object.fromEntries(inputs.map(k=>[k,0]))});
      const g=groups.get(key);g.spend_czk+=format.czkValue(r,'spend');g.revenue_czk+=format.czkValue(r,'revenue');for(const k of inputs)g[k]=g[k]===null||r[k]===null?null:g[k]+r[k];totals.spend+=r.spend;totals.purchases+=r.purchases;
    }
    return [...groups.values()].map(g=>{const result=metrics(g,totals);if(g.is_ghost)for(const key of ['roas','ctr','costLP','lpCheckout','checkoutPurchase','cvr'])result[key]=null;return result;});
  }
  function campaigns(rows){
    const map=new Map();for(const r of rows.filter(eligible)){
      const g=map.get(r.campaign_id)||{id:r.campaign_id,name:r.campaign_name,last:''};
      if((r.spend>0||r.impressions>0)&&r.date>g.last)g.last=r.date;map.set(g.id,g);
    }return [...map.values()].sort((a,b)=>b.last.localeCompare(a.last)||a.id.localeCompare(b.id));
  }
  function selection(rows,current){
    if(current!==null)return current;
    const delivered=campaigns(rows).filter(c=>c.last);if(!delivered.length)return null;
    if(delivered[0].last>='2026-11-25'&&/BF/i.test(delivered[0].name))return delivered.filter(c=>c.last>='2026-11-25'&&/BF/i.test(c.name)).map(c=>c.id);
    return [delivered[0].id];
  }
  function sort(rows,key,direction){return rows.map((r,i)=>({r,i})).sort((a,b)=>a.r[key]===null?(b.r[key]===null?a.i-b.i:1):b.r[key]===null?-1:(direction==='asc'?1:-1)*(a.r[key]-b.r[key])||a.i-b.i).map(x=>x.r);}
  function pinHeader(){
    const table=document.getElementById('promo-concept-table'),chrome=document.querySelector('.sticky-header');
    if(!table||!chrome)return;
    const controls=chrome.querySelector('.header-right');
    let frame;
    const update=()=>{
      frame=undefined;
      const tableBox=table.getBoundingClientRect(),bodyTop=table.tBodies[0].getBoundingClientRect().top;
      if(!tableBox.width)return;
      const chromeBottom=Math.max(chrome.getBoundingClientRect().bottom,controls?.getBoundingClientRect().bottom||0);
      const headHeight=table.tHead.offsetHeight;
      const shift=Math.max(0,Math.min(chromeBottom,tableBox.bottom-headHeight)-tableBox.top);
      table.style.setProperty('--concept-sticky-top',`${chromeBottom}px`);
      table.style.setProperty('--concept-sticky-shift',`${shift}px`);
      // Clip the scrolling body too: the app chrome can be translucent.
      const clip=shift>0?`inset(${Math.max(0,tableBox.top+shift+headHeight-bodyTop)}px 0 0)`:'none';
      table.style.setProperty('--concept-body-clip',clip);
    };
    const schedule=()=>{if(frame===undefined)frame=requestAnimationFrame(update);};
    const observer=new ResizeObserver(schedule);
    observer.observe(chrome);observer.observe(table);
    if(controls)observer.observe(controls);
    window.addEventListener('scroll',schedule,{passive:true});
    schedule();
  }
  return {inputs,eligible,identity,aggregate,total,campaigns,selection,sort,pinHeader};
});
