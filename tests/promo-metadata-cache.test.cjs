'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {memory}=require('./fixtures/mad-v2-isolated.cjs');
test('native format metadata checks every unique recent ad without performance calls and reuses verified results',async()=>{
 const {enrich}=require('../lib/glv-promo-metadata.cjs');const store=memory(),now=new Date('2026-12-01T05:00:00Z');let calls=0;
 const snapshot={payload:{rows:[{ad_id:'1',campaign_id:'10',date:'2026-11-25'},{ad_id:'1',campaign_id:'10',date:'2026-11-26'},{ad_id:'2',campaign_id:'10',date:'2026-11-26'},{ad_id:'old',date:'2026-11-24'}],native_cache:{}}};
 const fetcher=async url=>{calls++;assert.equal(new URL(url).pathname,'/v21.0/');assert.equal(new URL(url).searchParams.get('ids'),'1,2');return {ok:true,json:async()=>({'1':{id:'1',campaign_id:'10',creative:{image_hash:'a'}},'2':{id:'2',campaign_id:'10',creative:{video_id:'v'}}})};};
 const result=await enrich({snapshot,redis:store.redis,token:'private',fetcher,now,deadline:Date.now()+60000});assert.equal(result.payload.native_cache.metadata_complete,true);assert.equal(calls,1);assert.equal(result.payload.rows[0].asset_inventory.assets[0].kind,'image');assert.deepEqual(result.payload.rows[3],snapshot.payload.rows[3]);
 await enrich({snapshot,redis:store.redis,token:'private',fetcher,now,deadline:Date.now()+60000});assert.equal(calls,1);
});
