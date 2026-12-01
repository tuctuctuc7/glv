'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const concepts=require('../public/glv-meta-ads/promo-concepts.js'),formats=require('../public/glv-meta-ads/promo-format.js');
const row=(id,name,date='2026-11-30')=>({campaign_id:id,campaign_name:name,date,spend:1,impressions:1,revenue:1,purchases:1,ad_id:id,format:'Banner'});
const rows=[row('1','TUC_039_CZSK_Promo-BFCM'),row('2','TUC_052_CZSK_Promo-BF - Copy'),row('3','TUC_011_US_Promo-BFCM'),row('4','TUC_010_CZSK_BF'),row('5','TUC_030_CZSK_Promo_Old','2026-11-24')];
test('bottom concepts default includes all scoped BF campaigns, explicit None and subsets survive',()=>{assert.deepEqual(concepts.selection(rows,null),['1','2']);assert.deepEqual(concepts.selection(rows,[]),[]);assert.deepEqual(concepts.selection(rows,['2']),['2']);assert.deepEqual(concepts.selection(rows.slice(4),null),['5']);});
test('BFCM event follows spend continuity into December, not month buckets',()=>{const input=[row('1','TUC_039_CZSK_Promo-BFCM','2026-11-25'),row('1','TUC_039_CZSK_Promo-BFCM','2026-12-01'),row('2','TUC_052_CZSK_Promo-BF - Copy','2026-12-01')];const mix=formats.promoMix(input);assert.equal(mix.length,1);assert.equal(mix[0].label,'BFCM');assert.equal(mix[0].total.spend,3);});
