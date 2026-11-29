'use strict';
// Offline browser acceptance; all data is synthetic, with no upstream calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { payload } = require('./mad-full-parity.cjs');
const root = path.resolve(__dirname, '../public');
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/home/tom/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',
    headless: true, args: ['--no-sandbox'],
    env: { ...process.env, LD_LIBRARY_PATH: '/home/tom/.cache/hermes-browser-libs/root/usr/lib/x86_64-linux-gnu:/home/tom/.cache/hermes-browser-libs/root/usr/lib' },
  });
  const results = [];
  try {
    for (const {version, account, currency} of [
      {version:'glv-meta-ads',account:'TUC',currency:'CZK'},
      {version:'glv-meta-ads-v2',account:'TUC',currency:'CZK'},
      {version:'glv-meta-ads-v2',account:'All',currency:'USD'},
    ]) {
      const page = await browser.newPage();
      await page.clock.setFixedTime(new Date('2026-11-11T12:00:00Z'));
      await page.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.hostname === 'cdn.jsdelivr.net') {
          const name = u.pathname.includes('chart.js') ? 'chart.js' : u.pathname.endsWith('.css') ? 'grid.css' : 'grid.js';
          return route.fulfill({ path: '/home/tom/glv-creator-ghost-evidence/vendor/' + name, contentType: name.endsWith('.css') ? 'text/css' : 'text/javascript' });
        }
        if (u.hostname === 'api.frankfurter.dev') return route.fulfill({ json: { rates: { USD: .04 } } });
        if (u.hostname !== 'mad.test') return route.abort();
        if (u.pathname.startsWith('/api/')) return route.fulfill({ json: payload(u.searchParams, u.pathname.includes('-v2/')) });
        let file = path.join(root, u.pathname);
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ path: file, contentType: ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' })[path.extname(file)] || 'application/octet-stream' });
      });
      await page.goto(`http://mad.test/${version}/?account=${account}&currency=${currency}`);
      await page.waitForFunction(() => document.querySelector('#loading')?.style.display === 'none');
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.locator('[data-tab="czsk-promo"]').click();
        for (const theme of ['light', 'dark']) {
          await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
          for (const suffix of ['spend', 'roas', 'pie']) {
            const selector = '#chart-metric-promo-' + suffix;
            await page.locator(selector).selectOption('lp2co');
            assert.equal(await page.locator(selector + ' option:checked').textContent(), 'LP → Checkout');
            assert.match(await page.locator('#promo-chart-title-' + suffix).textContent(), /LP → Checkout/);
            if (suffix !== 'pie') {
              const values = await page.locator('#promo-chart-table-' + suffix).textContent();
              assert.ok(values.includes('25.00%'), 'selected chart: fixture checkouts / LP = 25%');
              const scale = await page.evaluate(suffix => {
                const chart = charts['promo-' + suffix];
                chart.stop(); chart.update('none');
                return {min:chart.scales.y.min,firstTick:chart.scales.y.ticks[0].value};
              }, suffix);
              assert.deepEqual(scale, {min:0,firstTick:0});
            }
            results.push({ version, account, currency, width, theme, selector, passed: true });
          }
        }
      }
      await page.close();
    }
    console.log(JSON.stringify({ synthetic: true, passed: results.length, results }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
