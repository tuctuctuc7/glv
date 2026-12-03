// Synthetic browser regression for both Promo Format Mix legends.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../public');
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname.startsWith('/api/')) return res.writeHead(200, {'Content-Type':'application/json'}).end('{"rows":[]}');
  const file = path.join(root, pathname, pathname.endsWith('/') ? 'index.html' : '');
  if (!file.startsWith(root + '/') || !fs.existsSync(file)) return res.writeHead(404).end();
  const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css'};
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
const rows = Array.from({length: 10}, (_, i) => ['Banner','Animated banner','Video'].map((format, j) => ({
  ad_id:`${i}-${j}`, ad_name:`Synthetic ${format}`, adset_id:`s-${j}`, adset_name:format,
  campaign_id:`c-${i}`, campaign_name:`TUC_${i}_CZSK_Sales_Promo`,
  date:`2026-${String(i+3).padStart(2,'0')}-02`, format, reason:'current_adset_label',
  spend:50-j*10, purchases:6-j, revenue:100, impressions:1000,
}))).flat();
const payload = {range:{since:'2026-03-01',until:'2026-12-02'}, rows};

async function legendPaint(page, scrollLeft) {
  return page.evaluate(scrollLeft => PROMO_FORMAT_CHART_KEYS.map(key => {
    const chart = charts[key];
    const scroller = chart.canvas.closest('.promo-chart-scroll');
    scroller.scrollLeft = scrollLeft;
    const colors = ['Banner','Animated banner','Video'];
    const buttons = chart.canvas.closest('.chart-card').querySelectorAll('.promo-format-legend button');
    return {key, scroll:scroller.scrollLeft, visible:colors.map((format, index) => {
      const wanted = chart.data.datasets.find(d => d.label === format).backgroundColor;
      const element = buttons[index]?.firstElementChild;
      if (element) {
        const rect = element.getBoundingClientRect();
        const rgb = wanted.match(/\w\w/g).map(n => parseInt(n,16));
        const card = scroller.parentElement.getBoundingClientRect();
        return buttons[index].textContent.trim() === format && rect.width > 0 && rect.height > 0 &&
          rect.left >= card.left && rect.right <= card.right && getComputedStyle(element).backgroundColor === `rgb(${rgb.join(', ')})`;
      }
      // Baseline: inspect the actual painted canvas pixel, including scroll clipping.
      const rect = chart.canvas.getBoundingClientRect();
      const clip = scroller.getBoundingClientRect();
      const hit = chart.legend.legendHitBoxes[chart.legend.legendItems.findIndex(item => item.text === format)];
      const x = hit.left+6, y = hit.top+5;
      const rgba = chart.ctx.getImageData(Math.floor(x*chart.currentDevicePixelRatio), Math.floor(y*chart.currentDevicePixelRatio), 1, 1).data;
      const painted = '#' + [...rgba.slice(0,3)].map(n => n.toString(16).padStart(2,'0')).join('');
      return painted === wanted && rgba[3] === 255 && rect.left+x >= clip.left && rect.left+x < clip.right;
    })};
  }), scrollLeft);
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const libs = '/home/tom/.cache/hermes-browser-libs/root';
  let browser;
  try {
    browser = await chromium.launch({executablePath:'/home/tom/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',headless:true,args:['--no-sandbox'],env:{...process.env,LD_LIBRARY_PATH:`${libs}/usr/lib/x86_64-linux-gnu:${libs}/usr/lib`,FONTCONFIG_PATH:`${libs}/etc/fonts`}});
    for (const version of ['glv-meta-ads','glv-meta-ads-v2']) for (const width of [1440,390,320]) {
      const page = await browser.newPage({viewport:{width,height:900},deviceScaleFactor:2,reducedMotion:'reduce'});
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('https://api.frankfurter.dev/**', route => route.fulfill({json:{rates:{USD:0.044}}}));
      await page.goto(`http://127.0.0.1:${server.address().port}/${version}/`,{waitUntil:'networkidle'});
      await page.locator('[data-tab="czsk-promo-creative"]').click();
      for (const theme of ['light','dark']) {
        await page.evaluate(({payload,theme}) => {
          setTheme(theme);
          promoFormatPayload = {...payload, generated_at:new Date().toISOString()};
          if (typeof MadV2Freshness !== 'undefined') {
            promoFormatPayload.report_currency = reportCurrency;
            promoFormatPayload.account_filter = reportAccount;
          }
          promoFormatError = '';
          refreshPromoFormats();
          for (const key of PROMO_FORMAT_CHART_KEYS) { charts[key].stop(); charts[key].update('none'); }
        }, {payload,theme});
        for (const left of [0, 23, 10000]) for (const result of await legendPaint(page,left)) {
          if (left) assert.ok(result.scroll >= 20, 'fixture must exercise horizontal clipping');
          assert.deepEqual(result.visible, [true,true,true], `${version}/${width}/${theme}/${result.key} at scroll ${result.scroll}: all three swatches visible`);
        }
        for (const key of ['spend','purchases']) {
          const button = page.getByRole('button',{name:'Banner',exact:true}).nth(key==='spend'?0:1);
          await button.focus();
          await button.press('Space');
          assert.equal(await button.getAttribute('aria-pressed'),'false');
          assert.equal(await page.evaluate(k => charts[`promo-format-${k}`].isDatasetVisible(0),key),false);
          await button.press('Enter');
          assert.equal(await button.getAttribute('aria-pressed'),'true');
          assert.equal(await page.evaluate(k => charts[`promo-format-${k}`].isDatasetVisible(0),key),true);
        }
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS both routes: both chart legends, horizontal scrolling, 3 widths, both themes, keyboard toggles');
  } finally { await browser?.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
