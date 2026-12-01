'use strict';
// Actual authenticated handlers over isolated memory storage. Optional private
// capture is never committed; its V2 FX replay is explicitly synthetic.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core'),publication=require('../lib/glv-history-publication.cjs'),promo=require('../lib/glv-mad-v2-isolated-promo.cjs');
const transport=require('./mad-shared-transport.cjs').create({clock:'2026-12-01T09:00:00Z'});
const evidence=process.env.PROMO_EVIDENCE||path.join(process.env.TMPDIR,'promo-native-browser');fs.mkdirSync(evidence,{recursive:true});
const assets=require('../lib/glv-promo-assets.cjs');
const sample=[['Banner',{image_hash:'a'}],['AnimatedBanners',{video_id:'b'}],['Video',{video_id:'c'}]].map(([name,creative],i)=>({ad_id:String(i+1),ad_name:'CC'+(i+1),adset_id:'10',adset_name:'Mixed',campaign_id:String(i+20),campaign_name:'TUC_0'+i+'_CZSK_Promo-BFCM_'+name,date:'2026-11-25',format:'Unknown',reason:'no_approved_mapping',spend:10+i,purchases:1,revenue:30,impressions:100,link_clicks:10,landing_page_views:5,checkouts:2,asset_inventory:assets.parseCreative(creative,'359758259164738')}));
const input=process.env.PROMO_PRIVATE_CAPTURE?JSON.parse(fs.readFileSync(process.env.PROMO_PRIVATE_CAPTURE)).datasets[0].payload:{schema_version:1,funnel_version:1,classification_version:2,inventory_version:2,reconciled:true,range:{since:'2026-03-01',until:'2026-11-30'},generated_at:'2026-12-01T05:00:00Z',rows:sample};
const root=path.resolve(__dirname,'../public'),errors=[],checks=[];
const server=http.createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/')){
  if(u.searchParams.get('type')?.startsWith('promo_')){
   res.status=n=>(res.statusCode=n,res);res.json=p=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(p));};
   await require(u.pathname.includes('-v2/')?'../api/glv-meta-ads-v2/fb-data.js':'../api/glv-meta-ads/fb-data.js')({method:'GET',headers:{cookie:'glv_meta_beta=offline-qa-only','accept-encoding':req.headers['accept-encoding']},query:Object.fromEntries(u.searchParams)},res);return;
  }
  const r=await transport.request(u.searchParams,u.pathname.includes('-v2/'));res.writeHead(r.code,{'Content-Type':'application/json'}).end(JSON.stringify(r.body));return;
 }
 let file=path.join(root,u.pathname);if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!file.startsWith(root)||!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
}catch(e){errors.push(String(e));res.writeHead(500).end();}});
(async()=>{let browser;try{
 transport.values.set(require('../lib/glv-promo-format.cjs').CACHE_KEY,JSON.stringify(input));
 const fx=Object.fromEntries(input.rows.map(r=>[r.date,{date:r.date,czk_per_usd:25,provider:'SYNTHETIC QA ONLY'}])),snapshot={payload:input,fx},generation_id=publication.digest(snapshot),range=input.range;
 await publication.publishBundle({key:promo.KEY,pieces:{daily:{snapshot,generation_id,range},aggregate:{generation_id,range},ads:{generation_id,range}},validate:promo.validate,write:async(k,v)=>transport.values.set(k,JSON.stringify(v))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:'/home/tom/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',headless:true,args:['--no-sandbox'],env:{...process.env,LD_LIBRARY_PATH:'/home/tom/.cache/hermes-browser-libs/root/usr/lib/x86_64-linux-gnu:/home/tom/.cache/hermes-browser-libs/root/usr/lib'}});
 for(const version of ['glv-meta-ads','glv-meta-ads-v2'])for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000},reducedMotion:'reduce'});page.on('pageerror',e=>errors.push(e.message));await page.clock.setFixedTime(new Date('2026-12-01T09:00:00Z'));
  await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===base)return route.continue();if(u.hostname==='cdn.jsdelivr.net'){const name=u.pathname.includes('chart.js')?'chart.js':u.pathname.endsWith('.css')?'grid.css':'grid.js';return route.fulfill({path:'/home/tom/glv-creator-ghost-evidence/vendor/'+name,contentType:name.endsWith('.css')?'text/css':'text/javascript'});}if(u.hostname==='api.frankfurter.dev')return route.fulfill({json:{rates:{USD:.04}}});return route.abort();});
  await page.goto(base+'/'+version+'/?account=TUC&currency=CZK',{waitUntil:'domcontentloaded'});await page.locator('[data-tab="czsk-promo-creative"]').click();await page.locator('#promo-concept-table tbody tr').first().waitFor({timeout:30000});
  const state=await page.evaluate(()=>({selected:conceptSelection.length,bf:PromoConcepts.campaigns(conceptPayload.rows).filter(c=>/BF/i.test(c.name)&&c.last>='2026-11-25').length,formats:[...new Set(promoFormatPayload.rows.filter(r=>r.date>='2026-11-25'&&!r.is_ghost).map(r=>r.format))],axes:PROMO_FORMAT_CHART_KEYS.map(k=>[charts[k].scales.y.min,charts[k].scales.y.max])}));
  assert.equal(state.selected,state.bf);assert.ok(state.formats.includes('Animated banner'));assert.ok(state.formats.includes('Banner'));assert.ok(state.formats.includes('Video'));assert.ok(!state.formats.includes('Unknown'));assert.deepEqual(state.axes,[[0,100],[0,100]]);
  for(const theme of ['dark','light']){await page.evaluate(t=>{setTheme(t);for(const k of PROMO_FORMAT_CHART_KEYS){charts[k].stop();charts[k].update('none');}},theme);await page.waitForTimeout(200);for(const section of ['promo-format-section','promo-concept-section'])await page.locator('#'+section).screenshot({path:path.join(evidence,`${version}-${width}-${theme}-${section}.png`)});checks.push({version,width,theme,...state});}
  await page.evaluate(()=>chooseConceptCampaigns([]));await page.reload({waitUntil:'domcontentloaded'});await page.locator('[data-tab="czsk-promo-creative"]').click();await page.waitForFunction(()=>conceptPayload!==null);assert.deepEqual(await page.evaluate(()=>conceptSelection),[]);assert.equal(await page.locator('#promo-concept-table tbody tr').count(),0);await page.close();
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,checks:checks.length,source:process.env.PROMO_PRIVATE_CAPTURE?'private V1 capture replay; V2 FX synthetic':'synthetic',evidence}));
}finally{fs.writeFileSync(path.join(evidence,'results.json'),JSON.stringify({checks,errors},null,2));await browser?.close();await new Promise(r=>server.close(r));transport.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
