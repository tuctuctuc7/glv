'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const modulePath = path.join(__dirname, '../public/glv-meta-ads-v2/creative-eval.js');
const api = fs.existsSync(modulePath) ? require(modulePath) : {};
const row = (extra = {}) => ({ account_id: 'account-a', ad_id: 'ad-a', ad_name: 'CC07', adset_name: '', campaign_id: 'campaign-a', campaign_name: 'Example_BAU', market: 'CZSK', date: '2026-11-03', spend: 10, revenue: 30, purchases: 2, impressions: 100, clicks: 8, lpv: 4, ...extra });
test('explicit ad code yields identity and untouched provenance', () => {
  assert.equal(typeof api.identity, 'function');
  const input = row({ad_name: 'Example_CC07_05_1080x1080 - Copy', adset_name: 'Mixed_PAC999'});
  const id = api.identity(input, {market: 'CZSK'});
  assert.equal(id.concept, 'CC07');
  assert.equal(id.variant, '05');
  assert.equal(id.reason, 'ad-code');
  assert.equal(id.status, 'mapped');
  assert.equal(id.provenance.ad_name, input.ad_name);
  assert.equal(api.identity(row()).variant, 'Not specified');
});
test('fallback is unambiguous and conflicts stay visible', () => {
  const fallback = api.identity(row({ad_name:'Example unnamed', adset_name:'Set_PAC999_V2'}));
  assert.equal(fallback.concept, 'PAC999');
  assert.equal(fallback.reason, 'adset-code');
  assert.equal(fallback.variant, 'Not specified');
  for (const [ad_name, adset_name] of [['CC07_PAC999','CC07'], ['CC07-08',''], ['PAC222 | 223 | 224',''], ['No code','CC07-08'], ['No code','CC07_08_09'], ['No code','CC07_PAC999']]) {
    const id = api.identity(row({ad_name,adset_name}));
    assert.equal(id.status, 'conflict', ad_name + ' / ' + adset_name);
    assert.equal(id.concept, ad_name);
  }
  assert.equal(api.identity(row({ad_name:'unmapped description',adset_name:''})).status, 'needs-mapping');
  const us = api.identity(row({ad_name:'CC03_CW44',adset_name:'CC04_CW45'}), {market:'US'});
  assert.equal(us.concept,'CW44 CC03');
  assert.equal(us.cw,'CW44');
  assert.equal(api.identity(row({ad_name:'CC03',adset_name:'Set_CW45'}),{market:'US'}).concept,'CW45 CC03');
  for (const market of ['US','CZSK']) {
    assert.equal(api.identity(row({ad_name:'CC03_CW44_CW45'}),{market}).status,'conflict');
    assert.equal(api.identity(row({ad_name:'CC03_CW44'}),{market}).concept,'CW44 CC03');
    assert.equal(api.identity(row({ad_name:'PAC057_02_CW43'}),{market}).concept,'CW43 PAC057');
    assert.equal(api.identity(row({ad_name:'PAC057_02_CW43'}),{market}).variant,'02');
    assert.equal(api.identity(row({ad_name:'CC03_CW00_CW99'}),{market}).concept,'CC03');
    assert.equal(api.identity(row({ad_name:'CC03',date:'2026-11-03'}),{market}).cw,null);
  }
});
test('named families preserve first numbers and override adset audiences', () => {
  for (const [name, concept, variant] of [
    ['AC85V2 | Example', 'AC85', 'V2'], ['AC51 | Example', 'AC51', 'Not specified'],
    ['Private_AI-EGC_001_04', 'AI EGC 01', '04'], ['Public_ai ugc 2_05', 'AI UGC 02', '05'],
    ['Shared_AI-UGC_01_no-CTA', 'AI UGC 01', 'Not specified'],
    ['AI UGC', 'AI UGC', 'Not specified'], ['Example_Cartoon_01', 'AI Cartoon', '01'],
    ['Example_Studio_02', 'AI Studio', '02'], ['Example_AI_Compilation', 'AI Compilation', 'Not specified']
  ]) {
    const result = api.identity(row({ad_name:name,adset_name:'Audience_CC99_AI-EGC_03'}));
    assert.equal(result.concept, concept, name);
    assert.equal(result.variant, variant, name);
    assert.equal(result.reason, 'ad-family');
  }
  const exact = api.identity(row({ad_id:'120251127757710687',ad_name:'Example LastDay Cartoon',adset_name:'PAC338'}));
  assert.equal(exact.concept, 'AI Cartoon: Last Day');
  assert.equal(exact.reason, 'verified-ad-id');
  assert.equal(api.identity(row({ad_id:'different',ad_name:'Example LastDay Cartoon'})).concept,'AI Cartoon');
});
test('animated campaign delivery never replaces explicit creative identity', () => {
  const campaign_name='Example_AnimatedBanners';
  const report=api.aggregate([row({ad_name:'CC03_01',campaign_name}),row({ad_id:'ad-b',ad_name:'CC04_02',campaign_name})],{market:'CZSK'});
  assert.deepEqual(report.parents.map(p=>p.concept),['CC03','CC04']);
  assert.equal(report.totals.spend,20);
  assert.equal(api.identity(row({ad_name:'Unknown creative',campaign_name})).status,'needs-mapping');
});
test('six verified descriptive identities map without invented codes and retain child variants', () => {
  // Verified identities only; names and metrics here are synthetic, not audit fixtures.
  const approved = [
    ['120249878573740685', 'Engagement Ad', null, 'Not specified'],
    ['120250548654240685', 'Healing', 'CW43', 'Not specified'],
    ['120250548655010685', 'Timeline', 'CW43', 'Not specified'],
    ['120250548655380685', 'Esthetician talking head', 'CW43', '01'],
    ['120250548655140685', 'Esthetician talking head', 'CW43', '02'],
    ['120250548654480685', 'Esthetician talking head', 'CW43', '03']
  ];
  const rows = approved.map(([ad_id, label, cw, variant]) => {
    const input = row({ad_id:'account-a:'+ad_id, ad_name:(cw ? cw+'_' : '')+'Synthetic descriptive source',market:'US'});
    const result = api.identity(input);
    assert.equal(result.concept,(cw ? cw+' ' : '')+label);
    assert.equal(result.variant,variant);
    assert.equal(result.status,'mapped');
    assert.equal(result.reason,'verified-descriptive-id');
    assert.equal(result.cw,cw);
    assert.equal(result.provenance.ad_name,input.ad_name);
    assert.equal(result.provenance.ad_id,input.ad_id);
    return input;
  });
  const snapshot=JSON.stringify(rows);
  const report=api.aggregate(rows,{market:'US'});
  assert.equal(report.parents.length,4);
  assert.deepEqual(report.parents.find(p=>p.concept==='CW43 Esthetician talking head').children.map(c=>c.variant),['01','02','03']);
  assert.deepEqual(report.totals,api.metrics(rows));
  for (const field of ['spend','revenue','purchases','impressions','clicks','lpv']) {
    assert.equal(report.parents.reduce((sum,p)=>sum+p.metrics[field],0),report.totals[field]);
    for (const p of report.parents) assert.equal(p.children.reduce((sum,c)=>sum+c.metrics[field],0),p.metrics[field]);
  }
  assert.equal(JSON.stringify(rows),snapshot);
  assert.equal(report.coverage.exceptions.length,0);
  for (const ad_name of ['Healing','CW43 Healing','CW43 Timeline','CW43 Esthetician talking head 01','Engagement Ad','Unknown descriptive creative']) {
    assert.equal(api.identity(row({ad_name})).status,'needs-mapping');
  }
  const conflicting=api.identity({...rows[1],ad_name:'CW43_CC07_PAC999'});
  assert.equal(conflicting.status,'conflict');
  assert.equal(conflicting.concept,'CW43_CC07_PAC999');
});

test('metrics are ratios of absolute sums with strict missing all-click availability', () => {
  assert.equal(typeof api.metrics, 'function');
  const m = api.metrics([row(),row({spend:30,revenue:10,purchases:1,impressions:300,clicks:12,lpv:6})]);
  assert.equal(m.spend,40); assert.equal(m.revenue,40); assert.equal(m.purchases,3);
  assert.equal(m.roas,1); assert.equal(m.ctr,5); assert.equal(m.cpm,100);
  assert.equal(m.cost_lpv,4); assert.equal(m.cvr,30);
  assert.equal(api.metrics([row(),row({clicks:null,link_clicks:99})]).ctr,null);
  assert.equal(api.metrics([row({clicks:0})]).ctr,0);
  const empty = api.metrics([]);
  assert.equal(empty.spend,0); assert.equal(empty.roas,null); assert.equal(empty.ctr,null);
  assert.throws(() => api.metrics([row({spend:NaN})]), /spend/);
});
test('aggregate builds account-isolated parents with variant children and source provenance', () => {
  assert.equal(typeof api.aggregate, 'function');
  const rows = [row({ad_name:'CC07_01'}), row({ad_id:'ad-b',ad_name:'CC07_02',spend:0,revenue:0,purchases:0,impressions:0,clicks:0,lpv:0}), row({date:'2026-11-04',ad_name:'CC07_01'}),row({account_id:'account-b',ad_name:'CC07_01'})];
  const original = JSON.stringify(rows);
  const report = api.aggregate(rows,{market:'CZSK'});
  assert.equal(report.parents.length,2);
  assert.equal(report.source_count,4); assert.equal(report.totals.spend,30);
  const parent = report.parents.find(p=>p.account_id==='account-a');
  assert.equal(parent.children.length,2); assert.equal(parent.metrics.spend,20);
  assert.equal(parent.children.reduce((n,c)=>n+c.metrics.spend,0),parent.metrics.spend);
  assert.equal(parent.children.find(c=>c.variant==='02').source_count,1);
  assert.equal(parent.provenance.length,3);
  assert.equal(parent.provenance[0].ad_name,'CC07_01');
  assert.equal(parent.provenance[0].campaign_id,'campaign-a');
  assert.equal(parent.period.key,'total');
  assert.equal(report.coverage.by_reason['ad-code'],4);
  assert.equal(JSON.stringify(rows),original);
  assert.notEqual(api.keys(rows[0]).source,api.keys(rows[2]).source);
  assert.notEqual(api.keys(rows[0]).concept,api.keys(rows[3]).concept);
  assert.throws(()=>api.aggregate([rows[0], {...rows[0]}],{market:'CZSK'}), /Duplicate source/);
});
test('filters isolate market accounts inclusive dates and case-sensitive CZSK groups', () => {
  const rows = [row(),row({ad_id:'b',campaign_name:'X_WL_Promo'}),row({ad_id:'c',campaign_name:'X_WL'}),row({ad_id:'d',campaign_name:'X_promo'}),row({ad_id:'e',market:'US',account_label:'TGLV'}),row({ad_id:'f',account_id:'other',date:'2026-11-05'})];
  const opts = {market:'CZSK',accounts:['account-a'],since:'2026-11-03',until:'2026-11-03'};
  assert.equal(api.aggregate(rows,{...opts,groups:['Promo']}).source_count,1);
  assert.equal(api.aggregate(rows,{...opts,groups:['WL']}).source_count,1);
  assert.equal(api.aggregate(rows,{...opts,groups:['BAU']}).source_count,2);
  assert.equal(api.aggregate(rows,{...opts,groups:[]}).source_count,0);
  assert.equal(api.aggregate(rows,{...opts,accounts:[]}).source_count,0);
  assert.equal(api.aggregate(rows,{market:'US',accounts:['TGLV'],groups:[]}).source_count,1);
  assert.equal(api.aggregate(rows,{...opts,since:'2026-11-04',until:'2026-11-05'}).source_count,0);
  assert.throws(()=>api.aggregate(rows,{market:'ROW'}), /market/);
  assert.throws(()=>api.aggregate(rows,{market:'CZSK',since:'2026-02-30'}), /date/);
  assert.throws(()=>api.aggregate(rows,{market:'CZSK',since:'2026-11-05',until:'2026-11-03'}), /range/);
  assert.throws(()=>api.aggregate([row({ad_id:''})],{market:'CZSK'}), /ad_id/);
  assert.throws(()=>api.aggregate([row({date:'2026-02-30'})],{market:'CZSK'}), /date/);
});
test('period grains use UTC Monday weeks and clipped calendar metadata without duplicating facts', () => {
  const rows = ['2026-11-29','2026-11-30','2026-12-01'].map(date=>row({date}));
  for (const [grain,count] of [['total',1],['day',3],['week',2],['month',2]]) {
    const result=api.aggregate(rows,{market:'CZSK',grain,since:'2026-11-29',until:'2026-12-01'});
    assert.equal(result.parents.length,count,grain);
    assert.equal(result.parents.reduce((n,p)=>n+p.metrics.spend,0),30,grain);
    for(const p of result.parents) {
      assert.equal(p.period.grain,grain);
      assert.deepEqual(p.children[0].period,p.period);
      assert.equal(p.metrics.spend,p.children.reduce((n,c)=>n+c.metrics.spend,0));
    }
  }
  const weekly=api.aggregate(rows,{market:'CZSK',grain:'week',since:'2026-11-29',until:'2026-12-01'});
  const last=weekly.parents.find(p=>p.period.key==='2026-11-30');
  assert.equal(last.period.calendar_until,'2026-12-06');
  assert.equal(last.period.until,'2026-12-01');
  assert.equal(last.source_count,2);
  assert.throws(()=>api.aggregate(rows,{market:'CZSK',grain:'year'}),/grain/);
});
test('canonical tokens preserve PAC padding and reject conflicting named families', () => {
  assert.equal(api.identity(row({ad_name:'PAC057 Example'})).concept,'PAC057');
  assert.equal(api.identity(row({ad_name:'AC51_AC57'})).status,'conflict');
  assert.equal(api.identity(row({ad_name:'AI_UGC_01_AI_UGC_02'})).status,'conflict');
  assert.equal(api.identity(row({ad_name:'AI-UGC-003-04'})).variant,'04');
  assert.equal(api.identity(row({ad_name:'AI UGC 001'})).concept,'AI UGC 01');
  for (const name of ['Engagement example','CW43_Example_Healing','CW43_Example_Timeline','CW43_Example_Talking 01','CW43_Example_Talking 02','CW43_Example_Talking 03']) {
    const id=api.identity(row({ad_name:name,adset_name:'Set_CW43',account_label:'TGLV'}),{market:'US'});
    assert.equal(id.concept,name); assert.equal(id.status,'needs-mapping');
  }
});
test('conflicting family reasons and unresolved ad keys remain auditable', () => {
  assert.equal(api.identity(row({ad_name:'AC51_AC57'})).reason,'conflicting-families');
  const rows = [row({ad_name:'Uncoded example'}),row({ad_id:'second',ad_name:'Uncoded example',spend:0}),row({ad_id:'third',ad_name:'CC07_PAC999'})];
  const result=api.aggregate(rows,{market:'CZSK'});
  assert.equal(result.parents.length,3);
  assert.equal(result.coverage.exceptions.length,3);
  assert.equal(result.coverage.by_reason['missing-code'],2);
  assert.equal(result.coverage.by_reason['conflicting-codes'],1);
  assert.equal(result.totals.spend,20);
  assert.notEqual(api.keys(rows[0]).concept,api.keys(rows[1]).concept);
});
test('browser UMD exports the same pure behavior as CommonJS', () => {
  const vm = require('node:vm'); const browser={};
  vm.runInNewContext(fs.readFileSync(modulePath,'utf8'),browser);
  assert.deepEqual(Object.keys(browser.GlvCreativeEval).sort(),Object.keys(api).sort());
  assert.equal(JSON.stringify(browser.GlvCreativeEval.aggregate([row()],{market:'CZSK'})),JSON.stringify(api.aggregate([row()],{market:'CZSK'})));
});
test('code token variants distinguish versions and hooks without format/date guesses', () => {
  for (const [name, concept, variant] of [
    ['PAC_436V3_V_Example_H2 - Copy', 'PAC436', 'V3 · H2'],
    ['PAC419_v6-9 - Copy 2', 'PAC419', 'V6-9'],
    ['PAC_335_2026 V2_hello-bar', 'PAC335', 'V2'],
    ['PAC210 Example static v3', 'PAC210', 'V3'],
    ['PAC_464_V_Example_436V2 hook', 'PAC464', 'Not specified'],
    ['CC07_1080x1080', 'CC07', 'Not specified'],
    ['CC07_2026-11-03', 'CC07', 'Not specified'],
    ['PAC457_9:16-only', 'PAC457', 'Not specified'],
    ['CC13B_02_1x1', 'CC13B', '02'],
    ['PAC_447_Example_H3', 'PAC447', 'H3']
  ]) {
    const result = api.identity(row({ad_name: name}));
    assert.equal(result.concept, concept, name);
    assert.equal(result.variant, variant, name);
  }
});
