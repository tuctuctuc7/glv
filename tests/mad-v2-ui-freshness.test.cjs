const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const dates=require('../public/glv-meta-ads-v2/dates.js');
const range={since:'2026-10-01',until:'2026-10-31'},now=Date.parse('2026-11-02T12:00:00Z');
const expected={range,currency:'USD',account:'All',now};
const payload=()=>({rows:[],complete:true,range,requested_range:range,cached_range:range,stale:false,coverage_complete:true,generated_at:'2026-11-02T00:00:00Z',report_currency:'USD',account_filter:'All'});
test('ordinary reports validate successful cache scope before normalization and atomically reject mixed generations',()=>{
 const file='public/glv-meta-ads-v2/freshness.js';assert.ok(fs.existsSync(file),'frontend freshness contract is required');
 const f=require('../'+file);
 assert.equal(f.bundle([payload(),payload(),payload()],expected).warning,'');
 // Actively wrong data (other request, account, currency, incomplete rows) is still rejected.
 for(const change of [
  {requested_range:{since:'2026-09-01',until:'2026-09-30'}},
  {cached_range:{since:'2026-09-01',until:'2026-09-30'}},
  {report_currency:'CZK'},{account_filter:'TUC'},{complete:false}
 ])assert.throws(()=>f.bundle([payload(),{...payload(),...change},payload()],expected),/scope|range|complete/i);
 // Missed refreshes cost days, not the dashboard: shown with a short note.
 const behind={...payload(),range:{since:'2026-09-01',until:'2026-09-30'},cached_range:{since:'2026-09-01',until:'2026-09-30'},stale:true,coverage_complete:false};
 const late=f.bundle([behind,behind,behind],expected);assert.equal(late.stale,true);assert.match(late.warning,/not refreshed yet.*2026-09-01 → 2026-09-30/);
 assert.match(f.bundle([{...payload(),coverage_complete:false}],expected).warning,/not refreshed yet/);
 // Generation differences: one strict retry probe, otherwise displayed with a note.
 const mixed=[payload(),payload(),{...payload(),generated_at:'2026-11-01T23:00:00Z'}];
 assert.throws(()=>f.bundle(mixed,{...expected,strict:true}),/generation/i);
 const shown=f.bundle(mixed,expected);assert.equal(shown.mixed,true);assert.match(shown.warning,/refreshed at different times/);
 assert.match(f.bundle(mixed,{...expected,custom:true}).warning,/read independently/);
 const aged={...payload(),stale:true,generated_at:'2026-10-31T00:00:00Z',warning:'Shared refresh pending'};
 const state=f.bundle([aged,aged,aged],expected);assert.equal(state.stale,true);assert.match(state.warning,/Last refreshed 2026-10-31 00:00 UTC; newer data pending/);assert.match(state.warning,/Shared refresh pending/);
 assert.equal(f.bundle([payload(),payload(),payload()],expected).warning,'','recovery clears stale status');
});
const html=fs.readFileSync('public/glv-meta-ads-v2/index.html','utf8');
test('incompatible HTTP200 responses never poison session cache',async()=>{
 const fn=html.match(/async function apiFetch\(type,scope=requestScope\(\)\)\{[\s\S]*?\n\}/)[0];
 let saved,calls=0;
 const context={MadV2Dates:dates,MadV2Freshness:require('../public/glv-meta-ads-v2/freshness.js'),reportCurrency:'USD',reportAccount:'All',apiUrl:()=>'/synthetic',responseCache:{get:async(key,loader)=>saved||(saved=await loader())},fetch:async()=>({ok:true,json:async()=>{calls++;return {...payload(),generated_at:new Date().toISOString(),...(calls===1?{range:{since:'2026-09-01',until:'2026-09-30'}}:{})};}})};
 vm.createContext(context);vm.runInContext(fn+';this.run=()=>apiFetch("aggregate",{customRange:'+JSON.stringify(range)+'})',context);
 await assert.rejects(context.run(),/range/i);await context.run();assert.equal(calls,2);
});
test('retained independent history still warns after requested-day rollover',()=>{
 const fn=html.match(/function promoHistoryWarning\(payload,error=''\)\{[\s\S]*?\n\}/)[0];
 const context={MadV2Dates:{commonCutoff:()=> '2026-11-08'},MadV2Freshness:require('../public/glv-meta-ads-v2/freshness.js'),reportCurrency:'USD',reportAccount:'All'};
 vm.createContext(context);vm.runInContext(fn+';this.run=promoHistoryWarning',context);
 const old={...payload(),range:{since:'2026-03-01',until:'2026-11-07'},requested_range:{since:'2026-03-01',until:'2026-11-07'},cached_range:{since:'2026-03-01',until:'2026-11-07'}};
 assert.match(context.run(old,'refresh unavailable'),/Stale last-good.*2026-03-01 → 2026-11-07/);
});
test('HTTP200 retained range has a simple actual-through label and a separate full-coverage notice',()=>{
 const f=require('../public/glv-meta-ads-v2/freshness.js');
 const oldRange={since:'2026-09-01',until:'2026-09-30'};
 const p={...payload(),range:oldRange,cached_range:oldRange,stale:true,coverage_complete:false,generated_at:'2026-10-02T00:00:00Z'};
 assert.equal(f.label([p,p],expected),'Data through 2026-09-30 · Last refresh 02 Oct 2026, 00:00 UTC');
 assert.match(f.bundle([p,p],expected).notice,/Selected dates.*2026-10-31.*showing latest available 2026-09-01 → 2026-09-30/);
});
