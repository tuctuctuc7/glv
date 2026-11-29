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
    for (const version of ['glv-meta-ads', 'glv-meta-ads-v2']) {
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
      await page.goto(`http://mad.test/${version}/?account=TUC&currency=CZK`);
      await page.waitForFunction(() => document.querySelector('#loading')?.style.display === 'none');
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const theme of ['light', 'dark']) {
          await page.evaluate(theme => setTheme(theme), theme);
          for (const tab of ['czsk-triage', 'czsk', 'us', 'czsk-promo', 'czsk-leadgen', 'czsk-promo-creative']) {
            await page.locator(`[data-tab="${tab}"]`).click();
            await page.waitForTimeout(100);
            const axes = await page.evaluate(() => Object.entries(charts).flatMap(([key, chart]) => {
              chart.stop(); chart.update('none');
              return Object.values(chart.scales).filter(scale => scale.type === 'linear').map(scale => ({key, axis: scale.id, min: scale.min, firstTick: scale.ticks[0]?.value}));
            }));
            assert.ok(axes.length, 'rendered numeric axes required');
            for (const axis of axes) {
              assert.equal(axis.min, 0, `${version}/${tab}/${axis.key}/${axis.axis} starts above zero`);
              assert.equal(axis.firstTick, 0, `${version}/${tab}/${axis.key}/${axis.axis} first tick`);
            }
            results.push({version, width, theme, tab, axes: axes.length});
          }
          await page.locator('[data-tab="czsk-triage"]').click();
          // Exercise every metric on both axes, including positive-only rates.
          for (const metric of await page.evaluate(() => TRIAGE_METRIC_OPTIONS.map(m => m.key))) {
            await page.evaluate(metric => {
              triageState['lp-checkout'].primary = metric;
              triageState['lp-checkout'].secondary = metric;
              refreshTriageChart('lp-checkout');
            }, metric);
            const state = await page.evaluate(() => {
              const c = charts['triage-lp-checkout']; c.stop(); c.update('none');
              return {min: [c.scales.y.min, c.scales.y1.min], data: c.data.datasets.map(d => d.data)};
            });
            assert.deepEqual(state.min, [0, 0], metric);
            if (metric === 'lp2co') assert.ok(state.data.every(values => values.every(v => v === 25)), 'unmodified percentage facts');
          }
          // Explicit negatives retain their facts even with the requested fixed domain.
          const signed = await page.evaluate(() => {
            const c = charts['triage-lp-checkout']; c.data.datasets[0].data = [-2, 5, 10]; c.update('none');
            return { min: c.scales.y.min, values: c.data.datasets[0].data };
          });
          assert.equal(signed.min, 0);
          assert.deepEqual(signed.values, [-2, 5, 10]);
        }
      }
      await page.close();
    }
    console.log(JSON.stringify({ synthetic: true, passed: results.length, results }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });