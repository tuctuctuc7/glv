'use strict';
// Focused offline Chromium regression. Production parsers/renderers, synthetic facts.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'public/glv-meta-ads-v2/index.html'),'utf8');
const slice=(a,b)=>{assert.ok(html.includes(a)&&html.includes(b));return html.slice(html.indexOf(a),html.indexOf(b));};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/home/tom/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',headless:true,args:['--no-sandbox'],env:{...process.env,LD_LIBRARY_PATH:'/home/tom/.cache/hermes-browser-libs/root/usr/lib/x86_64-linux-gnu:/home/tom/.cache/hermes-browser-libs/root/usr/lib'}});
 try{
  const page=await browser.newPage();page.on('pageerror',error=>console.error('PAGE:',error.message));await page.route('**/*',route=>route.abort());
  await page.setContent('<div id="creative-czsk"></div><section id="promo-concept-section"><table><thead><tr></tr></thead><tbody></tbody></table></section><div id="promo-concept-status"></div><div id="promo-concept-range"></div><div id="promo-concept-campaigns"><input class="filter-search" value=""><div id="filter-options-promo-concept"></div><span id="filter-label-promo-concept"></span></div>');
  for(const file of ['glv-meta-ads/presentation.js','glv-meta-ads/promo-format.js','glv-meta-ads/promo-concepts.js','glv-meta-ads/notice-policy.js','glv-meta-ads-v2/wl-report.js'])await page.addScriptTag({path:path.join(root,'public',file)});
  // Only unrelated page controls are stubbed; all metric and DOM table logic is production source.
  await page.addScriptTag({content:`let reportAccount='TUC',reportCurrency='CZK',campaignMeta={},adCreatives=[],grids={},filterState={'czsk-creative':null},creativeTypeFilter={czsk:'all'},includeLeadGen=false;const CAMPAIGN_COLORS=['#123'];const moneyLabel=x=>x,filterSearch=()=>{},promoHistoryWarning=()=>'',renderSourceEmpty=()=>false,filterTabRows=(s,r)=>r,sortRows=r=>r;
${slice('const parseAmt','function getCampaignColor')}${slice('function getCampaignColor','function fmt(')}${slice('function fmt(','function aggregate(')}${slice('function aggregate(','function metricForSort')}${slice('function processCreatives(','function getSegmentRows')}${html.match(/function campaignCode.*\n/)[0]}${slice('function escapeHtml(','function setPromoTableMode')}${slice('function renderCreatives(','const responseCache=')}renderCreatorWarning=()=>{};`});
  await page.addScriptTag({path:path.join(root,'public/glv-meta-ads-v2/promo-concepts-ui.js')});
  const account=require('../lib/glv-mad-v2.cjs').ACCOUNTS[0],date='2026-12-01',now=new Date('2026-12-02T06:00:00Z');
  const ad={id:'1',name:'PAC480 V3',campaign_id:'3',campaign_name:'TUC_040_CZSK_Promo_Test',adset_id:'2',adset_name:'Videos',date_start:date,date_stop:date,amount_spent:0,impressions:null,metric_unavailability:{impressions:'omitted_by_meta_zero_spend'},'actions:link_click':2,'actions:landing_page_view':1,'actions:omni_purchase':2,'actions:initiate_checkout':1,'action_values:omni_purchase':50,video_3_sec_watched_actions:2};
  const range={since:'2026-11-25',until:date},snap=(type,rows)=>({type,range,complete:true,complete_through:date,isolated_account_id:account.id,generation_id:'synthetic',generated_at:now.toISOString(),accounts:[{...account,rows}],fx:{[date]:{date,czk_per_usd:25}}});
  const observed={...ad,id:'4',amount_spent:20,impressions:100};delete observed.metric_unavailability;
  const campaign={...observed,id:'3',name:ad.campaign_name,amount_spent:18,impressions:150,'actions:omni_purchase':3,'action_values:omni_purchase':90};
  const prior={payload:{schema_version:1,funnel_version:1,classification_version:2,inventory_version:2,reconciled:true,range:{since:'2026-03-01',until:'2026-11-24'},generated_at:'2026-11-25T06:00:00Z',rows:[]},fx:{}};
  const snapshot=require('../lib/glv-promo-native-cache.cjs').compose({prior,bundle:{daily:snap('daily',[campaign]),ads:snap('ads',[ad,observed])},through:date,now});
  for(const currency of ['CZK','USD']){
   const payload=require('../lib/glv-mad-v2-promo.cjs').renderPromo(snapshot,currency,'TUC',now);
   await page.evaluate(({ad,payload,currency})=>{reportCurrency=currency;adCreatives=processCreatives([ad]);renderCreatives('czsk');conceptPayload=payload;conceptSelection=[payload.rows[0].campaign_id];renderPromoConcepts();},{ad,payload,currency});
   assert.equal(await page.locator('#creative-czsk tbody tr').count(),1,'zero-spend conversions must render in actual Creative table');
   const creative=await page.locator('#creative-czsk tbody tr td').allTextContents();assert.equal(creative[6],'2');for(const index of [15,17,18,19])assert.equal(creative[index],'—');
   const total=await page.locator('#promo-concept-section .subtotal-row td').allTextContents();assert.equal(total[5],'1.33%','total uses authoritative campaign impressions');assert.match(total[2],/^3/);
   const concept=await page.locator('#promo-concept-section tbody tr:not(.subtotal-row):not(.ghost-row) td').allTextContents();assert.equal(concept[5],'—','concept CTR must not use partial known impressions');assert.match(concept[2],/^4/);
   const ghost=await page.locator('#promo-concept-section .ghost-row td').allTextContents();assert.match(ghost[1],/^-/);assert.equal(ghost[5],'—');
   await page.locator('#promo-concept-section [data-sort="ctr"]').click();assert.equal(await page.locator('#promo-concept-section .subtotal-row td').nth(5).textContent(),'1.33%');
  }
  console.log(JSON.stringify({passed:true,currencies:['CZK','USD'],checks:['actual Creative DOM retains carryover purchases','CTR/CPM/hook/hold unavailable','actual native Promo composer and FX renderer','Promo DOM authoritative total CTR','concept/Ghost CTR unavailable','signed Ghosts','actual sort click']}));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
