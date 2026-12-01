'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),zlib=require('node:zlib');
test('large Promo response transports every fact below serverless body limit and round trips',()=>{
 const send=require('../lib/glv-promo-response.cjs').send;
 const payload={rows:Array.from({length:10000},(_,id)=>({id,name:'synthetic '.repeat(60),amount:1}))};
 const headers={};let body,status=200;const res={setHeader(k,v){headers[k]=v;},status(v){status=v;return this;},end(v){body=v;},json(v){body=JSON.stringify(v);}};
 send({headers:{'accept-encoding':'gzip, br'}},res,payload);assert.equal(status,200);assert.equal(headers['Content-Encoding'],'gzip');assert.ok(body.length<4*1024*1024);assert.deepEqual(JSON.parse(zlib.gunzipSync(body)),payload);
 send({headers:{}},res,payload);assert.equal(status,413);
});
