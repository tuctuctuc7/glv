'use strict';
const assets=require('./glv-promo-assets.cjs'),cache=require('./glv-mad-v2-cache.cjs'),storage=require('./glv-mad-v2-storage.cjs');
const KEY='glv:mad:v2:isolated:1:promo:metadata:1',ACCOUNT='359758259164738';
async function enrich({snapshot,redis,token,fetcher=fetch,now=new Date(),deadline=Date.now()+60000}){
 const ids=new Map(snapshot.payload.rows.filter(r=>r.date>='2026-11-25'&&!r.is_ghost).map(r=>[r.ad_id,r.campaign_id]));
 if(ids.size>6000)throw Error('Promo metadata scope exceeds limit');
 const stored=(await redis('GET',KEY)).result,prior=stored?storage.decode(stored):null;
 const entries=prior?.version===1&&prior.account_id===ACCOUNT?prior.entries:{};
 const valid=(id,e)=>e?.campaign_id===ids.get(id)&&Number.isFinite(Date.parse(e.checked_at))&&+now-Date.parse(e.checked_at)>=0&&+now-Date.parse(e.checked_at)<86400000&&e.inventory?.version===2;
 const pending=[...ids.keys()].filter(id=>!valid(id,entries[id]));
 const transport=cache.boundedTransport(fetcher,deadline-3000);
 for(let i=0;i<pending.length&&Date.now()<deadline-5000;i+=50){
  const batch=pending.slice(i,i+50);let data;
  try{
   if(!token)break;
   const url='https://graph.facebook.com/v21.0/?'+new URLSearchParams({ids:batch.join(','),fields:'id,campaign_id,'+assets.CREATIVE_FIELDS});
   const response=await transport(url,{headers:{Authorization:`Bearer ${token}`}});if(!response.ok)break;data=await response.json();
  }catch{break;}
  for(const id of batch)if(data[id]?.id===id&&data[id].campaign_id===ids.get(id)&&!data[id].error)entries[id]={campaign_id:ids.get(id),checked_at:now.toISOString(),inventory:assets.parseCreative(data[id].creative,ACCOUNT)};
  // A verified checkpoint after each bounded batch allows normal continuation.
  const checkpoint={version:1,account_id:ACCOUNT,entries:Object.fromEntries([...ids.keys()].filter(id=>entries[id]).map(id=>[id,entries[id]]))};
  await cache.publish(redis,KEY,checkpoint);
 }
 const missing=[...ids.keys()].filter(id=>!valid(id,entries[id]));
 return {...snapshot,payload:{...snapshot.payload,rows:snapshot.payload.rows.map(r=>r.date<'2026-11-25'||r.is_ghost?r:{...r,asset_inventory:entries[r.ad_id]?.campaign_id===r.campaign_id?entries[r.ad_id].inventory:r.asset_inventory||assets.parseCreative(null,ACCOUNT)}),native_cache:{...snapshot.payload.native_cache,metadata_checked_at:now.toISOString(),metadata_complete:missing.length===0,metadata_ads:ids.size,metadata_missing_ids:missing}}};
}
module.exports={KEY,enrich};
