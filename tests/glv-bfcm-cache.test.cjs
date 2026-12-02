const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
// The former expiring live cache is retired. Every date uses one pinned object.
test('calendar rollover and failed storage cannot re-enable source extraction',async()=>{
 const commands=[];
 for(const instant of ['2026-11-30T22:59:59Z','2026-11-30T23:00:01Z','2027-12-01T12:00:00Z']) {
  class Clock extends Date {constructor(...args){super(...(args.length?args:[instant]));}}
  const context={module:{exports:{}},require,Buffer,URL,AbortSignal,Date:Clock,process:{env:{CRON_SECRET:'synthetic',FB_ACCESS_TOKEN:'not-used',KV_REST_API_URL:'https://redis.example',KV_REST_API_READ_ONLY_TOKEN:'readonly'}},fetch:async(url,options)=>{
   assert.equal(url,'https://redis.example');commands.push(JSON.parse(options.body));return {ok:true,json:async()=>({result:null})};
  }};
  vm.runInNewContext(fs.readFileSync(require.resolve('../api/glv-bfcm/data.js'),'utf8'),context);
  let status;await context.module.exports({query:{},method:'GET',headers:{authorization:'Bearer synthetic'}},{setHeader(){},status(s){status=s;return this;},json(){}});
  assert.equal(status,503);
 }
 assert.equal(commands.length,3);
 assert(commands.every(c=>JSON.stringify(c)===JSON.stringify(['GET','glv:bfcm:frozen:2026-11-30:00a18a60e1997e37'])));
});
