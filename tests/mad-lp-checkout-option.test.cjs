const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

for (const version of ['glv-meta-ads', 'glv-meta-ads-v2']) {
  test(`${version}: chart options expose LP → Checkout with existing percentage math`, () => {
    const html = fs.readFileSync(path.join(__dirname, '../public', version, 'index.html'), 'utf8');
    const slice = (start, end) => html.slice(html.indexOf(start), html.indexOf(end));
    const context = vm.createContext({ moneyLabel: value => value });
    vm.runInContext(`${slice('const METRIC_REGISTRY', 'const LEAD_CHART_METRIC_OPTIONS')}
      ${slice('function aggregate(', 'function metricForSort(')}
      globalThis.options = CHART_METRIC_OPTIONS;
      globalThis.total = aggregate([
        {...emptyAgg(), lp: 100, checkouts: 20},
        {...emptyAgg(), lp: 900, checkouts: 30}
      ]);
      globalThis.value = computeChartMetric('lp2co', total, calcMetrics(total));
      globalThis.zero = computeChartMetric('lp2co', emptyAgg(), calcMetrics(emptyAgg()));`, context);
    assert.equal(context.options.filter(option => option.key === 'lp2co').length, 1);
    assert.equal(context.options.find(option => option.key === 'lp2co').label, 'LP → Checkout');
    assert.equal(context.value, 5, 'ratio must use summed inputs, not average daily rates');
    assert.equal(context.zero, 0, 'preserve existing zero-denominator behavior');
    assert.match(html, /\['lp2lead','lp2co','co2pur','lp2pur','ctr'\]\.includes\(key\)/);
  });
}
