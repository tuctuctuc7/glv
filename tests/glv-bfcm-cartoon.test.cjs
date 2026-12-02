const test = require('node:test');
const assert = require('node:assert/strict');
const {concept, summarize} = require('../lib/glv-bfcm.cjs');
test('approved Last Day creative maps by exact ad ID only', () => {
  const row={ad_id:'120251131923860687',ad_name:'2026-11-15_V_Black Friday_LastDay_Cartoon_01',campaign_id:'1',campaign_name:'CZSK_Promo-BFCM',spend:'12',impressions:'100'};
  assert.equal(concept(row),'AI Cartoon: Last Day');
  assert.equal(concept({...row,ad_id:'120251131923860688'}),`Unmapped · ${row.ad_name} [120251131923860688]`);
  const report=summarize([row]);
  assert.equal(report.rows[0].concept,'AI Cartoon: Last Day');
  assert.equal(report.totals.spend,12);
});
