const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('both MADs install a zero minimum for all numeric axes before rendering', () => {
  const Chart = { defaults: { scales: { linear: {} } } };
  vm.runInNewContext(read('public/glv-meta-ads/shared-ui.js'), { Chart });
  assert.equal(Chart.defaults.scales.linear.min, 0);
  for (const version of ['glv-meta-ads', 'glv-meta-ads-v2']) {
    const html = read(`public/${version}/index.html`);
    assert.match(html, /shared-ui\.js\?v=zero-axis-20261128/);
    assert.ok(html.indexOf('chart.js') < html.indexOf('shared-ui.js'));
    assert.ok(html.indexOf('shared-ui.js') < html.indexOf('function refreshTriageChart('));
  }
});
