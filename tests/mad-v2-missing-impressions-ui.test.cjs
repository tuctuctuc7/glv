'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function runtime(){
 const html=fs.readFileSync(require('node:path').join(__dirname,'../public/glv-meta-ads-v2/index.html'),'utf8');
 const slice=(a,b)=>{assert.ok(html.includes(a)&&html.includes(b));return html.slice(html.indexOf(a),html.indexOf(b));};
 const ctx=vm.createContext({GlvWlReport:require('../public/glv-meta-ads-v2/wl-report.js'),MadPresentation:require('../public/glv-meta-ads/presentation.js'),reportAccount:'All'});
 vm.runInContext(`let campaignMeta={};const CAMPAIGN_COLORS=['#123456'];${slice('const parseAmt','function getCampaignColor')}${slice('function getCampaignColor','function fmt(')}${slice('function extractDate','function fmtDate')}${slice('function processRow','function getSegmentRows')}${slice('function aggregate(','function metricForSort')}${slice('function byDate(rows','function fmtChartDate')}${html.match(/const campaignGroupKey=.*;/)[0]}${html.match(/function campaignCode.*\n/)[0]}`,ctx);return ctx;
}
test('actual V2 normalizers retain zero-spend conversions and propagate unknown delivery through ratios and daily reducers',()=>{
 const ctx=runtime();ctx.wire={id:'1',name:'CC1',campaign_id:'3',campaign_name:'TUC_003_CZSK_Promo_Test',account_id:'synthetic',account_label:'TUC',amount_spent:0,impressions:null,metric_unavailability:{impressions:'omitted_by_meta_zero_spend'},reach:10,'actions:omni_purchase':2,'action_values:omni_purchase':50,'actions:link_click':1,video_3_sec_watched_actions:2};
 const result=vm.runInContext(`(()=>{const r={...processRow(wire),date:'2026-12-01'},observed={...r,impressions:100};return {row:r,creatives:processCreatives([wire]),metrics:calcMetrics(r),aggregate:aggregate([observed,r]),daily:byDate([r,observed]),monthly:byPeriod([observed,r],null,'month'),chart:computeChartMetric('ctr',r,calcMetrics(r))};})()`,ctx);
 assert.equal(result.row.impressions,null);assert.equal(result.row.purchases,2);
 assert.equal(result.creatives.length,1);assert.equal(result.creatives[0].impressions,null);assert.equal(result.creatives[0].hookRate,null);assert.equal(result.creatives[0].holdRate,null);
 for(const key of ['ctr','cpm','frequency'])assert.equal(result.metrics[key],null);
 assert.equal(result.aggregate.impressions,null);assert.equal(result.aggregate.purchases,4);assert.equal(result.daily[0].impressions,null);assert.equal(result.monthly[0].impressions,null);assert.equal(result.chart,null);
 assert.equal(vm.runInContext("processRow({...wire,impressions:0}).impressions",ctx),0);
});
test('actual cached zoom preserves unknown ad impressions in either order without weakening other operands',()=>{
 const {aggregateDaily}=require('../public/glv-meta-ads/browser-extract.js'),range={since:'2026-11-30',until:'2026-12-01'};
 const missing={id:'1',account_id:'synthetic',amount_spent:0,impressions:null,metric_unavailability:{impressions:'omitted_by_meta_zero_spend'},'actions:omni_purchase':2,native:{amount_spent:0,impressions:null}};
 const observed={...missing,amount_spent:10,impressions:100,native:{amount_spent:10,impressions:100}};delete observed.metric_unavailability;
 for(const rows of [[missing,observed],[observed,missing]]){const [row]=aggregateDaily(rows,range);assert.equal(row.impressions,null);assert.equal(row.native.impressions,null);assert.equal(row.metric_unavailability.impressions,'omitted_by_meta_zero_spend');assert.equal(row['actions:omni_purchase'],4);}
 assert.throws(()=>aggregateDaily([{...missing,metric_unavailability:undefined}],range));
 assert.throws(()=>aggregateDaily([{...missing,amount_spent:1}],range));
 assert.throws(()=>aggregateDaily([{...missing,impressions:'bad'}],range));
});
