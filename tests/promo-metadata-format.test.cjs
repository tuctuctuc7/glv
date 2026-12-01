'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fmt=require('../lib/glv-promo-format.cjs'),assets=require('../lib/glv-promo-assets.cjs');
const row=(kind='image',extra={})=>({ad_id:'1',ad_name:'PAC999',adset_id:'2',adset_name:'Mixed',campaign_id:'3',campaign_name:'TUC_039_CZSK_Sales_Promo-BFCM',date:'2026-11-25',format:'Unknown',reason:'no_approved_mapping',spend:1,purchases:1,revenue:2,impressions:10,link_clicks:2,landing_page_views:1,checkouts:1,asset_inventory:assets.parseCreative(kind==='video'?{video_id:'99'}:{image_hash:'abc'},'359758259164738'),...extra});
const payload=rows=>({schema_version:1,funnel_version:1,inventory_version:2,classification_version:2,reconciled:true,range:{since:'2026-03-01',until:'2026-11-30'},generated_at:'2026-12-01T05:00:00Z',rows});
test('actual source media classifies BFCM, animated source identity follows duplicate campaigns, no CC/PAC guessing',()=>{
 const input=payload([row('image'),row('video',{ad_id:'2',campaign_id:'4',campaign_name:'TUC_042_CZSK_Promo-BFCM_AnimatedBanners'}),row('video',{ad_id:'3',campaign_id:'5',campaign_name:'TUC_049_CZSK_Promo-BFCM_Winners'}),row('image',{ad_id:'4',date:'2026-11-24'})]);
 const out=fmt.sliceCachedFormats(input,input.range,new Date('2026-12-01T06:00:00Z'));
 assert.deepEqual(out.rows.map(r=>r.format),['Banner','Animated banner','Animated banner','Unknown']);
 assert.deepEqual(out.rows[3],input.rows[3]);
 assert.equal(out.rows[0].reason,'configured_image_metadata');
});
test('animated identity survives a narrowed V2 reader after source campaign leaves the date slice',async()=>{
 const p=payload([row('video',{ad_id:'1',campaign_id:'4',date:'2026-11-25',campaign_name:'TUC_042_CZSK_Promo-BFCM_AnimatedBanners'}),row('video',{ad_id:'2',campaign_id:'5',date:'2026-11-30',campaign_name:'TUC_049_CZSK_Promo-BFCM_Winners'})]);
 const fx={'2026-11-25':{date:'2026-11-25',czk_per_usd:25},'2026-11-30':{date:'2026-11-30',czk_per_usd:25}},snapshot={payload:p,fx};
 const pub=require('../lib/glv-history-publication.cjs'),promo=require('../lib/glv-mad-v2-isolated-promo.cjs'),values=new Map(),generation_id=pub.digest(snapshot);
 await pub.publishBundle({key:promo.KEY,pieces:{daily:{snapshot,range:p.range,generation_id},aggregate:{range:p.range,generation_id},ads:{range:p.range,generation_id}},validate:promo.validate,write:async(k,v)=>values.set(k,v)});
 const rendered=await promo.readRender(async k=>values.get(k),{type:'promo_formats',currency:'CZK',account:'TUC',range:{since:'2026-11-30',until:'2026-11-30'}},new Date('2026-12-01T06:00:00Z'));
 assert.equal(rendered.rows[0].format,'Animated banner');
 const audit=await promo.audit({redis:async(cmd,k)=>({result:values.has(k)?JSON.stringify(values.get(k)):null}),now:new Date('2026-12-01T06:00:00Z')});
 assert.equal(audit.verified,false,'legacy same-cutoff publication lacks native source and baseline evidence');
});
test('mixed dynamic sources remain Unknown and preserve all metrics',()=>{
 const r=row();r.asset_inventory=assets.parseCreative({asset_feed_spec:{images:[{hash:'a'}],videos:[{video_id:'v'}]}},'359758259164738');
 const p=payload([r]),out=fmt.sliceCachedFormats(p,p.range,new Date('2026-12-01T06:00:00Z'));
 assert.equal(out.rows[0].format,'Unknown');assert.equal(out.rows[0].reason,'mixed_configured_media');assert.equal(out.rows[0].spend,r.spend);
});
