'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const policy=require('../public/glv-meta-ads/notice-policy.js');
test('only known methodology is informational; mixed or unknown source failures stay crucial',()=>{
 for(const text of ['', 'TUC/CZSK only; TGLV is not part of the Promo dataset','Daily-derived totals from cached observations; period unique reach and frequency are unavailable. Missing days are not zero.'])assert.equal(policy.freshness(text),'info',text);
 for(const text of ['Incomplete source facts','Refresh unavailable','Sections were refreshed at different times; totals may differ slightly until the next refresh.','Some days in this range are not refreshed yet.','TUC/CZSK only; TGLV is not part of the Promo dataset Refresh failed','Unknown warning'])assert.equal(policy.freshness(text),'critical',text);
});
test('validated expected LA day-close lag is informational; missing accounts and older gaps are not',()=>{
 const now=Date.parse('2026-11-15T00:30:00Z'),range={since:'2026-11-08',until:'2026-11-14'};
 const p={date_policy:'account-isolated',account_filter:'All',range,requested_range:range,generated_at:new Date(now).toISOString(),account_coverage:[{account_id:'359758259164738',range,complete_through:range.until,partial:false,generated_at:new Date(now).toISOString()},{account_id:'1021777267558882',range,complete_through:'2026-11-13',partial:true,generated_at:new Date(now).toISOString()}]};
 const text='TGLV: partial for 2026-11-08 → 2026-11-14; available 2026-11-08 → 2026-11-14, complete through 2026-11-13; source 2026-11-15 00:30 UTC. Missing days are not zero. Last refreshed 2026-11-15 00:30 UTC; newer data pending. Some days in this range are not refreshed yet. Account coverage is partial, missing or retained at its actual range; no missing days have been zero-filled.';
 assert.equal(policy.freshness(text,[p],now),'info');
 assert.equal(policy.freshness(text+' Refresh unavailable',[p],now),'critical');
 assert.equal(policy.freshness(text,[p],now+12*3600000),'critical');
 for(const change of [c=>c[1].complete_through='2026-11-12',c=>c[0].partial=true,c=>c[1].range=null,c=>c.pop()]){const bad=structuredClone(p);change(bad.account_coverage);assert.equal(policy.freshness(text,[bad],now),'critical');}
});
test('verified account-prefix retention is nonblocking, arbitrary metadata warnings fail visible',()=>{
 assert.equal(policy.naming(['TUC: campaign prefix mismatch; retained under account 359758259164738']),'info');
 assert.equal(policy.naming(['TUC: campaign prefix mismatch; retained under account 359758259164738','Unknown source issue']),'critical');
});
