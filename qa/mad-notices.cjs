'use strict';
// Synthetic source replay only; no live reads, refreshes or writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const engine=process.env.MAD_NOTICE_ENGINE||'chromium',touch=process.env.MAD_NOTICE_TOUCH==='1';
const {payload}=require('./mad-full-parity.cjs');
const root=path.resolve(__dirname,'../public'),evidence=process.env.MAD_NOTICE_EVIDENCE||'/home/tom/.hermes/release-evidence/glv-mad-notices';
const tabs=['czsk','czsk-triage','czsk-promo','czsk-promo-creative','czsk-leadgen','us','wl'];
(async()=>{
 fs.mkdirSync(evidence,{recursive:true});
 const libs='/home/tom/.cache/hermes-browser-libs/root';
 const browser=await (engine==='webkit'?webkit:chromium).launch({executablePath:engine==='webkit'?'/home/tom/.cache/ms-playwright/webkit-2370/pw_run.sh':process.env.CHROME_PATH||'/home/tom/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',headless:true,args:engine==='webkit'?[]:['--no-sandbox'],env:{...process.env,PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS:'1',LD_LIBRARY_PATH:`${libs}/usr/lib/x86_64-linux-gnu:${libs}/usr/lib`,FONTCONFIG_FILE:'/home/tom/.hermes/release-evidence/glv-bfcm-compact/fonts.conf',FONTCONFIG_PATH:`${libs}/etc/fonts`,__EGL_VENDOR_LIBRARY_FILENAMES:`${libs}/usr/share/glvnd/egl_vendor.d/50_mesa.json`,LIBGL_DRIVERS_PATH:`${libs}/usr/lib/x86_64-linux-gnu/dri`}});
 const results=[];
 try{
 for(const version of ['glv-meta-ads','glv-meta-ads-v2']){
  const page=await browser.newPage({viewport:{width:1440,height:1000},hasTouch:touch,serviceWorkers:'block'});let scenario='healthy';const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-11-11T12:00:00Z'));
  await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='cdn.jsdelivr.net'){const name=u.pathname.includes('chart.js')?'chart.js':u.pathname.endsWith('.css')?'grid.css':'grid.js';return route.fulfill({path:'/home/tom/glv-creator-ghost-evidence/vendor/'+name,contentType:name.endsWith('.css')?'text/css':'text/javascript'});}
   if(u.hostname==='api.frankfurter.dev')return route.fulfill({json:{rates:{USD:.04}}});
   if(u.hostname!=='mad.test')return route.abort();
   if(u.pathname.startsWith('/api/')){
    if(scenario==='failed')return route.fulfill({status:503,json:{error:'Synthetic required source unavailable'}});
    const data=payload(u.searchParams,u.pathname.includes('-v2/'));
    for(const row of data.rows||[])if(row.partnership?.reason==='metadata_unavailable'&&scenario!=='metadata-failed')row.partnership.reason='no_positive_metadata';
    return route.fulfill({json:data});
   }
   let file=path.join(root,u.pathname);if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
   return fs.existsSync(file)?route.fulfill({path:file,contentType:({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream'}):route.fulfill({status:404,body:''});
  });
  await page.goto(`http://mad.test/${version}/?account=TUC&currency=CZK`);
  await page.waitForFunction(()=>document.querySelector('#loading').style.display==='none');
  await page.locator('[data-tab="wl"]').click();await page.waitForSelector('#wl-overview');
  assert.equal(await page.locator('#wl-warning').isVisible(),false,'routine partnership verification must not remain a visible banner');
  const facts=()=>page.evaluate(()=>JSON.stringify({aggregate:aggregateCampaigns,daily:dailyCampaigns,ads:adCreatives}));
  const baseline=await facts();
  for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:width===1440?1000:844});
   for(const theme of ['light','dark']){
    await page.evaluate(t=>{setTheme(t);for(const c of Object.values(charts)){c.options.animation=false;c.update('none');}},theme);
    for(const tab of tabs){
     await page.locator(`[data-tab="${tab}"]`).click();
     const button=page.locator(`[data-mad-tab-info="panel-${tab}"]`);await button.waitFor();
     assert.equal(await button.count(),1,'one first-heading button');
     assert.equal(await button.evaluate(e=>Boolean(e.parentElement.closest('button'))),false,'not nested in disclosure');
     await button.scrollIntoViewIfNeeded();
     await page.screenshot({path:path.join(evidence,`${version}-${width}-${theme}-${tab}-closed.png`)});
     await button.focus();const id=await button.getAttribute('aria-controls'),popup=page.locator('#'+id);
     await page.keyboard.press('ArrowDown');assert.equal(await popup.evaluate(e=>document.activeElement===e),true,'keyboard can enter and scroll disclosure');
     assert.equal(await popup.isVisible(),true,'keyboard focus opens info');
     if(tab==='wl')assert.match(await popup.innerText(),/Partnership verification.*Unverified does not mean disabled/s);
     const box=await popup.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=(width===1440?1000:844)+1,'viewport contained');
     await page.screenshot({path:path.join(evidence,`${version}-${width}-${theme}-${tab}-open.png`)});
     await page.keyboard.press('Escape');assert.equal(await popup.isVisible(),false);assert.equal(await button.evaluate(e=>document.activeElement===e),true,'Escape restores focus without reopening');
     if(width===1440&&!touch){await page.mouse.move(0,0);await button.hover();assert.equal(await popup.isVisible(),true,'hover opens');await popup.hover();await page.waitForTimeout(220);assert.equal(await popup.isVisible(),true,'pointer can enter popup');await page.keyboard.press('Escape');}
     await button[touch?'tap':'click']();assert.equal(await popup.isVisible(),true,'click/tap pins');await button[touch?'tap':'click']();assert.equal(await popup.isVisible(),false,'second click closes');
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'no horizontal page overflow');
     assert.equal(await facts(),baseline,'disclosure does not change facts');
     assert.equal(await page.locator('.panel.active [data-mad-notice="critical"]:visible').count(),0,'healthy tab has no critical banners');
     results.push({version,width,theme,tab,scenario:'healthy',passed:true});
    }
   }
  }
  // Filter rerenders replace WL headings. They must not leak old dialogs/icons.
  await page.locator('[data-tab="wl"]').click();
  const initialPanels=await page.locator('.section-info-panel').count();
  for(const value of ['__none','Kristyna','ActionKate','__all']){
   await page.locator('#wl-creator').selectOption(value);await page.waitForTimeout(20);
   assert.equal(await page.locator('[data-mad-tab-info="panel-wl"]').count(),1);
   assert.equal(await page.locator('.section-info-panel').count(),initialPanels,'no orphan popovers');
   const b=page.locator('[data-mad-tab-info="panel-wl"]');await b.click();const pop=page.locator('#'+await b.getAttribute('aria-controls'));
   if(value==='__none')assert.doesNotMatch(await pop.innerText(),/Parent naming conflicts/,'None clears prior conflict details');
   await page.keyboard.press('Escape');
  }
  // Source failure cannot disappear into an informational disclosure.
  scenario='metadata-failed';await page.evaluate(()=>GlvWlUI.load(true));
  assert.equal(await page.locator('#wl-issues').isVisible(),true);assert.match(await page.locator('#wl-issues').innerText(),/metadata lookups failed/);
  scenario='failed';await page.evaluate(()=>loadData({force:true}));await page.evaluate(()=>GlvWlUI.load(true));
  for(const width of [1440,390])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:width===1440?1000:844});await page.evaluate(t=>setTheme(t),theme);
   for(const tab of tabs){
    await page.locator(`[data-tab="${tab}"]`).click();
    const alert=page.locator(tab==='wl'?'#wl-status':'#error');assert.equal(await alert.isVisible(),true,'failed source remains visible');
    assert.equal(await alert.getAttribute('data-mad-notice'),'critical');assert.equal(await alert.getAttribute('role'),'alert');
    const color=await alert.evaluate(e=>getComputedStyle(e).color);assert.equal(color,theme==='dark'?'rgb(255, 180, 171)':'rgb(180, 35, 24)','critical notice is red');
    await alert.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(evidence,`${version}-${width}-${theme}-${tab}-critical.png`)});
    results.push({version,width,theme,tab,scenario:'failed',passed:true});
   }
  }
  scenario='healthy';await page.evaluate(()=>loadData({force:true}));await page.evaluate(()=>GlvWlUI.load(true));
  assert.equal(await page.locator('#error').isVisible(),false,'successful refresh clears source failure');
  assert.equal(await page.locator('#wl-status').isVisible(),false,'successful WL refresh returns status to info');
  assert.equal(await page.locator('#wl-issues').isVisible(),false);
  assert.equal(await facts(),baseline,'recovery preserves metrics');assert.deepEqual(errors,[]);
  await page.close();
 }
 assert.equal(results.length,2*tabs.length*(3*2+2*2));assert.ok(results.every(r=>r.passed));
 fs.writeFileSync(path.join(evidence,'results.json'),JSON.stringify({synthetic:true,engine,touch,results},null,2));console.log(JSON.stringify({evidence,checks:results.length}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
