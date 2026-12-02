// Synthetic fixtures only: no production/client data.
const { chromium } = require(require.resolve('playwright-core', {paths:[process.env.BFCM_NODE_MODULES || '/home/tom/glv-bfcm-safari/node_modules']}));
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'../public');
const campaigns=[{id:'1',name:'Promo-BFCM A'},{id:'2',name:'Promo-BFCM B'},{id:'3',name:'Promo-BFCM Zero'}];
const daily_rows=[];
for(let day=25;day<=30;day++) for(const [campaign_id,concept,m] of [['1','CC01',1],['2','CC01',2],['1','AI UGC 01',3],['2','PAC02',4]]) daily_rows.push({campaign_id,concept,date:`2026-11-${day}`,spend:day*m,purchases:m,revenue:day*m*m,impressions:100*m,clicks:10*m,lpv:5*m,ad_count:1});
const fixture={account_id:'act_359758259164738',schema_version:'glv-bfcm/frozen-v1',reporting_period:'frozen',daily_breakdown:true,since:'2026-11-25',until:'2026-11-30',date:'2026-11-30',partial_day:false,currency:'CZK',timezone:'Europe/Prague',frozen_at:'2026-12-01T01:00:00Z',generated_at:'2026-12-01T00:00:00Z',campaigns,rows:daily_rows,daily_rows,totals:{}};
(async()=>{
 const server=http.createServer((req,res)=>{let file=path.join(root,req.url.split('?')[0]);if(file.endsWith('/'))file+='index.html';try{res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));}catch{res.statusCode=404;res.end();}}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 let browser;
 try {
 browser=await chromium.launch({headless:true});
 for(const width of [1440,390,320]) {
 const page=await browser.newPage({viewport:{width,height:900}});let requests=[];const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/glv-bfcm/data**',route=>{requests.push(route.request().url());return route.fulfill({json:fixture});});
 await page.goto(`http://127.0.0.1:${server.address().port}/glv-bfcm/`);
 await page.waitForFunction(()=>!document.querySelector('#notice').textContent.includes('Loading'));
 assert.equal(await page.locator('#range-to').inputValue(),'2026-11-30','frozen end before render');
 assert.equal(await page.locator('#refresh').count(),0,'no refresh control');
 assert.equal(await page.locator('.parent-row').count(),3,'concept count');
 assert.match(await page.locator('#period-badge').innerText(),/Frozen/);
 assert.equal(new URL(requests[0]).search,'','fetch canonical snapshot without params');
 await page.locator('#daily-breakdown').check();assert.equal(await page.locator('.daily-row').count(),18);
 await page.locator('#range-from').fill('2026-11-26');await page.locator('#range-from').dispatchEvent('change');
 assert.equal(await page.locator('.daily-row').count(),15);
 assert.equal(await page.locator('[data-view="periods"]').count(),1,'Private/Public view available');
 await page.locator('[data-view="periods"]').click();
 assert.equal(await page.locator('thead .period-label').count(),2,'period labels stay readable within horizontal scroll');
 assert.equal(await page.locator('thead [scope="colgroup"]').count(),2);
 assert.equal(await page.locator('thead [data-sort]').count(),14);
 assert.match(await page.locator('thead').innerText(),/Private[\s\S]*2026-11-25[\s\S]*2026-11-26[\s\S]*narrowed/i);
 assert.equal(await page.locator('.parent-row').count(),3);
 const cc=page.locator('.parent-row').filter({has:page.getByText('CC01',{exact:true})});
 const cells=await cc.locator('td').allTextContents();
 assert.deepEqual(cells,['78.00','3','1.67×','10.00%','260.00','5.20','20.00%','342.00','12','1.67×','10.00%','285.00','5.70','20.00%']);
 assert.equal(await page.locator('#kpis strong').nth(0).innerText(),'1,400.00');
 for(const theme of ['light','dark']) {
 if(await page.locator('html').getAttribute('data-theme')!==theme)await page.locator('#theme-switch').click();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no document overflow');
 for(const [v,count] of [['concept',3],['detail',4],['campaign',3],['periods',3]]) {
 await page.locator(`[data-view="${v}"]`).click();assert.equal(await page.locator('.parent-row').count(),count);
 assert.equal(await page.locator('.daily-row').count(),count*5);
 for(const group of v==='periods'?['private','public']:[''])for(const metric of ['spend','purchases','roas','ctr','cpm','cost_lpv','cvr']){
  const sel=`[data-group="${group}"][data-sort="${metric}"]`;
  await page.locator(sel).focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator(sel).evaluate(el=>document.activeElement===el),true,`${v} ${group} ${metric} preserves keyboard focus after sorting`);
  const first=await page.locator(sel).locator('..').getAttribute('aria-sort');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator(sel).evaluate(el=>document.activeElement===el),true);
  assert.notEqual(await page.locator(sel).locator('..').getAttribute('aria-sort'),first,'second Enter toggles sort without refocusing');
 }
 }
 for(const group of ['private','public']) for(const metric of ['spend','purchases','roas','ctr','cpm','cost_lpv','cvr']) {
 const sel=`[data-group="${group}"][data-sort="${metric}"]`;
 await page.locator(sel).click();assert.equal(await page.locator(sel).locator('..').getAttribute('aria-sort'),'descending');
 const index=['spend','purchases','roas','ctr','cpm','cost_lpv','cvr'].indexOf(metric)+(group==='public'?7:0);
 const ordered=async direction=>{const values=await page.locator('.parent-row').evaluateAll((rows,i)=>rows.map(r=>Number(r.querySelectorAll('td')[i].textContent.replace(/[,×%]/g,''))),index);assert.ok(values.every((v,i)=>!i||(direction==='desc'?values[i-1]>=v:values[i-1]<=v)),`${group} ${metric} ${direction} numerical ordering`);};
 await ordered('desc');
 await page.locator(sel).click();assert.equal(await page.locator(sel).locator('..').getAttribute('aria-sort'),'ascending');await ordered('asc');
 }
 const before=await page.locator('.parent-row th').first().boundingBox();
 await page.locator('.table-scroll').evaluate(el=>el.scrollLeft+=300);
 const after=await page.locator('.parent-row th').first().boundingBox();assert.ok(Math.abs(before.x-after.x)<1,'sticky concept');
 await page.locator('#search').fill('AI UGC');assert.equal(await page.locator('.parent-row').count(),1);
 await page.locator('#search').fill('');
 await page.locator('#campaign-trigger').click();await page.locator('#campaign-none').click();await page.keyboard.press('Escape');
 for(const v of ['concept','detail','campaign','periods']){await page.locator(`[data-view="${v}"]`).click();assert.equal(await page.locator('.parent-row').count(),0);}
 assert.equal(await page.locator('#kpis strong').nth(0).innerText(),'0.00');
 await page.locator('#daily-breakdown').uncheck();assert.equal(await page.locator('.parent-row').count(),0);
 await page.locator('#campaign-trigger').click();await page.locator('#campaign-all').click();await page.keyboard.press('Escape');
 await page.locator('#daily-breakdown').check();
 }
 await page.locator('#range-from').fill('2026-11-28');await page.locator('#range-from').dispatchEvent('change');
 assert.match(await page.locator('thead').innerText(),/No selected dates/i);
 assert.equal(await page.locator('.parent-row td').first().innerText(),'0.00');
 assert.equal(await page.locator('.parent-row td').nth(2).innerText(),'—');
 await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));});
 assert.equal(requests.length,1,'controls must not refetch');
 assert.deepEqual(errors,[]);
 await page.close();console.log(`PASS frozen local filtering ${width}px`);
 }
 for(const mutation of [{account_id:'act_wrong'},{schema_version:'glv-bfcm/v4'},{reporting_period:'custom'},{daily_breakdown:false},{partial_day:true},{since:'2026-11-26'},{until:'2026-12-01'},{date:'2026-12-01'},{timezone:'UTC'},{currency:'USD'},{daily_rows:[{date:'2026-12-01'}]},{frozen_at:'2026-12-01T01:00:00'},{generated_at:'invalid'}]) {
 const page=await browser.newPage();let count=0;
 await page.route('**/api/glv-bfcm/data**',route=>{count++;return route.fulfill({json:{...fixture,...mutation}});});
 await page.goto(`http://127.0.0.1:${server.address().port}/glv-bfcm/`);
 await page.waitForFunction(()=>!document.querySelector('#notice').textContent.includes('Loading'));
 assert.match(await page.locator('#notice').innerText(),/Reload the page/,JSON.stringify(mutation));
 assert.equal(await page.locator('.parent-row').count(),0);assert.equal(count,1);
 await page.locator('#range-from').fill('2026-11-26');await page.locator('#range-from').dispatchEvent('change');
 assert.match(await page.locator('#notice').innerText(),/Reload the page/,'failed snapshot cannot be hidden by local filter');
 await page.close();
 }
 console.log('PASS snapshot identity rejection matrix');
 } finally {if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
