const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const root=require('node:path').resolve(__dirname,'..');
function loader(env={},fetcher=async()=>{throw new Error('Unexpected network')}) {
 const ctx={module:{exports:{}},require:require('node:module').createRequire(root+'/api/glv-bfcm/data.js'),process:{env},fetch:fetcher,AbortSignal,URL,Buffer};
 vm.runInNewContext(fs.readFileSync(root+'/api/glv-bfcm/data.js','utf8'),ctx);
 return ctx.module.exports;
}
async function call(handler,query={},headers={authorization:'Bearer allowed'}) {
 const res={headers:{},setHeader(k,v){this.headers[k]=v;},status(s){this.code=s;return this;},json(b){this.body=b;return this;}};
 await handler({method:'GET',headers,query},res);return res;
}
test('frozen API never falls back to Meta when snapshot storage is absent',async()=>{
 let requests=0;
 const h=loader({CRON_SECRET:'allowed',FB_ACCESS_TOKEN:'must-not-be-used'},async()=>{requests++;throw new Error('No source refresh');});
 const r=await call(h);
 assert.equal(r.code,503);assert.match(r.body.error,/frozen|snapshot/i);assert.equal(requests,0);
});
test('auth, method and query gates precede all storage reads',async()=>{
 const h=loader({CRON_SECRET:'allowed'});
 assert.equal((await call(h,{},{})).code,401);
 for(const query of [{force:'1'},{since:'2026-11-25',until:'2026-12-01'},{daily:['1','0']}])assert.equal((await call(h,query)).code,400);
 const res={setHeader(){},status(n){this.code=n;return this;},json(){return this;}};
 await h({method:'POST',headers:{authorization:'Bearer allowed'}},res);assert.equal(res.code,405);
});
test('write credentials are never substituted for the required read-only binding',async()=>{
 const h=loader({CRON_SECRET:'allowed',KV_REST_API_URL:'https://redis.example',KV_REST_API_TOKEN:'writer',UPSTASH_REDIS_REST_TOKEN:'writer'});
 assert.equal((await call(h)).code,503);
});
test('the only network operation is GET of the pinned key; corrupt data fails closed',async()=>{
 let requests=0;
 const h=loader({CRON_SECRET:'allowed',KV_REST_API_URL:'https://redis.example',KV_REST_API_READ_ONLY_TOKEN:'reader'},async(url,opts)=>{
  requests++;assert.equal(url,'https://redis.example');assert.equal(opts.headers.Authorization,'Bearer reader');
  assert.deepEqual(JSON.parse(opts.body),['GET','glv:bfcm:frozen:2026-11-30:00a18a60e1997e37']);
  return {ok:true,json:async()=>({result:'{"fake":true}'})};
 });
 assert.equal((await call(h)).code,503);assert.equal(requests,1);
});
test('verified private snapshot is served identically on repeated reads', {skip:!process.env.BFCM_FROZEN_SNAPSHOT},async()=>{
 const text=fs.readFileSync(process.env.BFCM_FROZEN_SNAPSHOT,'utf8');
 const h=loader({CRON_SECRET:'allowed',KV_REST_API_URL:'https://redis.example',KV_REST_API_READ_ONLY_TOKEN:'reader'},async()=>({ok:true,json:async()=>({result:text})}));
 const first=await call(h),second=await call(h);assert.equal(first.code,200);assert.equal(second.code,200);
 assert.equal(JSON.stringify(first.body),text);assert.equal(JSON.stringify(second.body),text);
 assert.equal(first.body.until,'2026-11-30');assert.equal(first.body.partial_day,false);
});
