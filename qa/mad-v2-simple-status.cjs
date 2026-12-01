'use strict';
// Focused extension of the actual-reader browser harness; synthetic fixtures only.
const assert=require('node:assert/strict'),path=require('node:path');
module.exports=async function simpleStatus({page,base,width,evidence,setScenario,setFailure,requests,checks}){
 const settled=async()=>{await page.waitForFunction(()=>document.querySelector('#loading').style.display==='none'&&lastGoodSources?.[2]&&!sourceErrors.ads);};
 const header=()=>page.locator('#updated-at').textContent();
 const capture=async name=>{
  if(width<=720&&await page.locator('#mobile-controls-toggle').getAttribute('aria-expanded')!=='true')await page.locator('#mobile-controls-toggle').click();
  assert.equal(await page.locator('#updated-at').isVisible(),true);
  const geometry=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,box:document.querySelector('#updated-at').getBoundingClientRect().toJSON()}));
  assert.ok(geometry.scroll<=width+1&&geometry.box.right<=width+1,JSON.stringify(geometry));
  await page.screenshot({path:path.join(evidence,`${width}-simple-${name}.png`)});
  checks.push({width,scenario:name,label:await header(),notice:await page.locator('#error').textContent(),noticeVisible:await page.locator('#error').isVisible()});
 };
 setScenario('partial');await page.goto(base);await settled();
 assert.match(await header(),/^Data through 2026-11-14 · Last refresh 15 Nov 2026, 09:00 UTC · TGLV partial$/);
 assert.equal(await page.locator('#error').isVisible(),false);
 assert.match(await page.locator('#updated-at').getAttribute('title'),/TGLV: partial.*complete through 2026-11-13/);
 await capture('partial');
 const count=requests.length,label=await header();
 await page.evaluate(()=>loadData());assert.equal(requests.length,count,'exact local extract makes no requests');assert.equal(await header(),label);assert.equal(await page.locator('#error').isVisible(),false);
 await capture('local-partial');
 // Covered subset uses the real browser extract, preserving its source timestamp.
 await page.evaluate(()=>{customRange={since:'2026-11-10',until:'2026-11-13'};datePreset=null;return loadData();});
 assert.equal(requests.length,count,'covered subset makes no requests');
 assert.match(await header(),/^Data through 2026-11-13 · Last refresh 15 Nov 2026, 09:00 UTC · TGLV complete$/);
 assert.match(await page.locator('#error').textContent(),/Daily-derived totals/);
 await capture('local-subset');
 await page.evaluate(()=>{customRange=null;datePreset='last_30d';return loadData();});
 setFailure(true);await page.evaluate(()=>loadData({force:true}));
 assert.equal(await header(),label);assert.match(await page.locator('#error').textContent(),/Refresh unavailable/);assert.ok(await page.evaluate(()=>aggregateCampaigns.length>0));
 await capture('failed-refresh');setFailure(false);
 for(const scenario of ['fresh','missing-tglv','missing-tuc','age-stale','rollover']){
  setScenario(scenario);await page.evaluate(()=>loadData({force:true}));await settled();
  const notice=await page.locator('#error').textContent();
  if(scenario==='fresh'){assert.match(await header(),/TGLV complete$/);assert.equal(await page.locator('#error').isVisible(),false);}
  else {
   assert.equal(await page.locator('#error').isVisible(),true);
   if(scenario.startsWith('missing')){const account=scenario==='missing-tuc'?'TUC':'TGLV';assert.match(await header(),new RegExp(account+' missing'));assert.match(notice,new RegExp(account+': missing coverage'));}
   if(scenario==='age-stale')assert.match(notice,/newer data pending/);
   if(scenario==='rollover'){assert.match(await header(),/^Data through 2026-10-15/);assert.match(notice,/Selected dates.*showing latest available/);assert.match(await page.locator('#date-btn-range').textContent(),/Available 2026-10-01 – 2026-10-15/);}
  }
  await capture(scenario);
 }
 // Cold retained-history load, not only the in-memory recovery branch.
 await page.reload();await settled();assert.match(await header(),/^Data through 2026-10-15/);assert.match(await page.locator('#error').textContent(),/Selected dates.*showing latest available/);await capture('cold-retained');
 setScenario('partial');await page.goto(base+'?account=TUC');await settled();assert.doesNotMatch(await header(),/TGLV/);assert.equal(await page.locator('#error').isVisible(),false);await capture('tuc-only');
 setScenario('fresh');
};
