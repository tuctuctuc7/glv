(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.PromoConcepts=factory();})(globalThis,()=>{
  'use strict';
  const format=typeof module==='object'&&module.exports?require('./promo-format.js'):globalThis.PromoFormat;
  const inputs=['spend','purchases','revenue','impressions','link_clicks','landing_page_views','checkouts'];
  const eligible=r=>/^(TUC|GLV)_\d+_/.test(r.campaign_name)&&r.campaign_name.includes('_CZSK_')&&!r.campaign_name.includes('_US_')&&r.campaign_name.includes('_Promo');
  function identity(name){
    // One ad-level concept; campaign scope is applied by aggregate below.
    if(/(?<![\p{L}\p{N}])AI[ _]+UGC(?![\p{L}\p{N}])/iu.test(name))return {label:'AI UGC Compilation',key:'special:ai-ugc-compilation',warning:''};
    if(/(?<![\p{L}\p{N}])(?:AI[ _]+Cartoon|V[ _]+Cartoon)(?![\p{L}\p{N}])/iu.test(name))return {label:'AI Cartoon (Zlatovlaska)',key:'special:ai-cartoon',warning:''};
    if(/(?<![\p{L}\p{N}])(?:AI[ _]+Studio|V[ _]+Studio)(?![\p{L}\p{N}])/iu.test(name))return {label:'AI Studio',key:'special:ai-studio',warning:''};
    const codes=[...new Set((name.match(/(?<![A-Za-z0-9])(?:CC|PAC)[ _]*\d+(?![A-Za-z0-9])/gi)||[]).map(s=>s.replace(/[ _]/g,'').toUpperCase()))];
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
      const id=r.is_ghost?{label:r.label,key:'ghost',is_ghost:true,warning:'Signed reconciliation adjustment; not an observed creative or concept'}:identity(r.ad_name),key=JSON.stringify([r.campaign_id,id.key]);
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
  return {inputs,eligible,identity,aggregate,total,campaigns,selection,sort};
});
