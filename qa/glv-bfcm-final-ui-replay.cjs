// Private local replay, not authenticated production browser acceptance.
const {chromium}=require(require.resolve('playwright-core',{paths:[process.env.BFCM_NODE_MODULES||'/home/tom/glv-bfcm-safari/node_modules']}));
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const snapshot=JSON.parse(fs.readFileSync(process.env.BFCM_SNAPSHOT,'utf8'));
const evidence=process.env.BFCM_EVIDENCE;assert.ok(evidence,'Set private BFCM_EVIDENCE directory');fs.mkdirSync(evidence,{recursive:true,mode:0o700});
const root=path.resolve(__dirname,'../public');
(async()=>{
 const server=http.createServer((req,res)=>{let file=path.join(root,req.url.split('?')[0]);if(file.endsWith('/'))file+='index.html';try{res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));}catch{res.statusCode=404;res.end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 let browser;
 try {browser=await chromium.launch({headless:true});
 for(const width of [1440,390,320]) {
 const page=await browser.newPage({viewport:{width,height:1000}});let requests=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/glv-bfcm/data**',route=>{requests++;assert.equal(new URL(route.request().url()).search,'');return route.fulfill({json:snapshot});});
 await page.goto(`http://127.0.0.1:${server.address().port}/glv-bfcm/`);await page.waitForSelector('.parent-row');
 const counts={concept:new Set(snapshot.daily_rows.map(r=>r.concept)).size,detail:new Set(snapshot.daily_rows.map(r=>JSON.stringify([r.campaign_id,r.concept]))).size,campaign:snapshot.campaigns.length};counts.periods=counts.concept;
 const sum=rows=>rows.reduce((a,r)=>{for(const k of Object.keys(a))a[k]+=Number(r[k]||0);return a;},{spend:0,purchases:0,revenue:0,clicks:0,impressions:0,lpv:0});
 const fmt=(v,k)=>v===null?'—':new Intl.NumberFormat('en-GB',{maximumFractionDigits:2,minimumFractionDigits:k==='purchases'?0:2}).format(v)+(k==='roas'?'×':['ctr','cvr'].includes(k)?'%':'');
 const values=rows=>{const a=sum(rows),d=(x,y,m=1)=>y>0?x/y*m:null;return Object.entries({spend:a.spend,purchases:a.purchases,roas:d(a.revenue,a.spend),ctr:d(a.clicks,a.impressions,100),cpm:d(a.spend,a.impressions,1000),cost_lpv:d(a.spend,a.lpv),cvr:d(a.purchases,a.lpv,100)}).map(([k,v])=>fmt(v,k));};
 for(const theme of ['light','dark']) {
 if(await page.locator('html').getAttribute('data-theme')!==theme)await page.locator('#theme-switch').click();
 for(const v of Object.keys(counts)){await page.locator(`[data-view="${v}"]`).click();assert.equal(await page.locator('.parent-row').count(),counts[v]);assert.deepEqual(await page.locator('#kpis strong').allTextContents(),values(snapshot.daily_rows));}
 const actual=await page.locator('.parent-row').evaluateAll(rows=>rows.map(r=>({label:r.querySelector('th').textContent,values:[...r.querySelectorAll('td')].map(c=>c.textContent)})));
 for(const row of actual){const facts=snapshot.daily_rows.filter(r=>r.concept===row.label);assert.deepEqual(row.values,[...values(facts.filter(r=>r.date<='2026-11-26')),...values(facts.filter(r=>r.date>='2026-11-27'))]);}
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:path.join(evidence,`glv-bfcm-final-ui-${width}-${theme}.png`),fullPage:true});
 }
 await page.locator('#daily-breakdown').check();assert.equal(await page.locator('.daily-row').count(),counts.concept*6);
 await page.locator('#range-from').fill('2026-11-26');await page.locator('#range-from').dispatchEvent('change');assert.deepEqual(await page.locator('#kpis strong').allTextContents(),values(snapshot.daily_rows.filter(r=>r.date>='2026-11-26')));
 await page.locator('#campaign-trigger').click();await page.locator('#campaign-none').click();await page.keyboard.press('Escape');
 for(const v of Object.keys(counts)){await page.locator(`[data-view="${v}"]`).click();assert.equal(await page.locator('.parent-row').count(),0);}
 assert.equal(requests,1);assert.deepEqual(errors,[]);await page.close();console.log(`PASS private snapshot replay ${width}px: all views, every grouped metric, KPIs, daily, None, one fetch`);
 }
 } finally {if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
