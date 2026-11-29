const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const guard = fs.readFileSync(path.join(root, 'scripts/verify-glv-release.cjs'), 'utf8');

function runGuard(transform) {
  const errors = [];
  let exited = false;
  const mockedFs = { ...fs, readFileSync(file, options) {
    const value = fs.readFileSync(file, options);
    return typeof value === 'string' ? transform(String(file), value) : value;
  } };
  try {
    vm.runInNewContext(guard, {
      __dirname: path.join(root, 'scripts'),
      require: name => name === 'node:fs' ? mockedFs : require(name),
      console: { log() {}, error: message => errors.push(message) },
      process: { exit() { exited = true; throw new Error('guard exit'); } },
    });
  } catch (error) { if (!exited) throw error; }
  return { exited, errors };
}

for (const version of ['glv-meta-ads', 'glv-meta-ads-v2']) {
  test(`production release guard rejects missing LP → Checkout in ${version}`, () => {
    const result = runGuard((file, text) => file.endsWith(`/public/${version}/index.html`)
      ? text.replace(/(const CHART_METRIC_OPTIONS = \[[^\]]*)'lp2co',/, '$1') : text);
    assert.equal(result.exited, true);
    assert.ok(result.errors.some(message => message.includes(`${version} chart options must include LP → Checkout`)), result.errors.join('\n'));
  });
}

test('production release guard rejects lost zero-axis baseline', () => {
  const result = runGuard((file, text) => file.endsWith('/public/glv-meta-ads/shared-ui.js')
    ? text.replace('Chart.defaults.scales.linear.min=0;', '') : text);
  assert.equal(result.exited, true);
  assert.ok(result.errors.some(message => message.includes('MAD numeric axes must start at zero')), result.errors.join('\n'));
});
