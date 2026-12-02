// Synthetic layout stress fixture; no production data or credentials.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../public');
const daily_rows=Array.from({length:30},(_,i)=>['2026-11-25','2026-11-27'].map(date=>({date,campaign_id:'1',concept:i?'CC'+i:'Animated banners',spend:144857.04,purchases:126,revenue:420633,impressions:230000,clicks:2576,lpv:1473}))).flat();
const report={schema_version:'glv-bfcm/frozen-v1',account_id:'act_359758259164738',currency:'CZK',timezone:'Europe/Prague',reporting_period:'frozen',since:'2026-11-25',until:'2026-11-30',date:'2026-11-30',daily_breakdown:true,partial_day:false,frozen_at:'2026-12-01T06:17:27.051Z',generated_at:'2026-12-01T06:17:27.049Z',rows:daily_rows,daily_rows,campaigns:[{id:'1',name:'TUC_Promo-BFCM_Long_campaign_name_for_wrapping'}]};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.BFCM_CHROMIUM?{executablePath:process.env.BFCM_CHROMIUM}:{}),args:['--no-sandbox']});
 try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://bfcm.test/**',route=>{const p=new URL(route.request().url()).pathname;if(p==='/api/glv-bfcm/data')return route.fulfill({json:report});const file=path.join(root,p==='/glv-bfcm/'?'glv-bfcm/index.html':p);return route.fulfill({body:fs.readFileSync(file),contentType:p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/html'});});
 for(const width of [1920,1440,1366,1280,1220,1024,390,320])for(const theme of ['light','dark']){
  await page.setViewportSize({width,height:1000});await page.goto('http://bfcm.test/glv-bfcm/');await page.waitForSelector('.parent-row');
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  if(width>=1220)assert.equal(await page.locator('.kpi').evaluateAll(cards=>cards.filter(card=>{const value=card.querySelector('strong'),range=document.createRange();range.selectNodeContents(value);return range.getBoundingClientRect().right>card.getBoundingClientRect().right-6;}).length),0,'KPI values stay inside their cards');
  for(const view of ['concept','detail','campaign','periods']){
   await page.locator(`[data-view="${view}"]`).click();
   const geometry=await page.evaluate(()=>{const main=document.querySelector('main').getBoundingClientRect(),scroll=document.querySelector('.table-scroll');return {page:document.documentElement.scrollWidth,main:main.width,client:scroll.clientWidth,scroll:scroll.scrollWidth,clipped:[...document.querySelectorAll('tbody td, .metric-sort')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent)};});
   assert(geometry.page<=width,`${width} ${theme} ${view} page overflow`);
   assert(geometry.main>=width-25,`${width} full-width shell`);
   if(width>=1220){assert(geometry.scroll<=geometry.client+1,`${width} ${theme} ${view} horizontal scroll ${JSON.stringify(geometry)}`);assert.deepEqual(geometry.clipped,[],`${width} ${view} clipped values`);}
   assert.equal(await page.locator('.parent-row').count(),view==='campaign'?1:30);
  }
  assert.equal(await page.locator('.parent-row').first().locator('td').count(),14);
  const before=await page.locator('.parent-row').first().locator('td').allTextContents();
  await page.locator('[data-sort="spend"][data-group="public"]').click();assert.deepEqual(await page.locator('.parent-row').first().locator('td').allTextContents(),before);
  await page.locator('#daily-breakdown').check();assert.equal(await page.locator('.daily-row').count(),180);
  await page.locator('#daily-breakdown').uncheck();
  if(width>=1220){await page.locator('.table-scroll').evaluate(e=>e.scrollTop=300);const tops=await page.evaluate(()=>({panel:document.querySelector('.table-scroll').getBoundingClientRect().top,top:document.querySelector('thead tr:first-child th').getBoundingClientRect().top,bottom:document.querySelector('thead tr:nth-child(2) th').getBoundingClientRect().top}));assert(Math.abs(tops.panel-tops.top)<2);assert(Math.abs(tops.bottom-tops.top-72)<2);}
  await page.locator('.table-scroll').evaluate(e=>e.scrollTop=0);
  if(process.env.BFCM_EVIDENCE&&[1440,1280,390].includes(width)){fs.mkdirSync(process.env.BFCM_EVIDENCE,{recursive:true});await page.screenshot({path:path.join(process.env.BFCM_EVIDENCE,`density-${width}-${theme}.png`),fullPage:true});}
  console.log(`PASS ${width}px ${theme}: four views, all metrics, sort, daily, full-width${width>=1220?', no table overflow, sticky headers':''}`);
 }
 assert.deepEqual(errors,[]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
