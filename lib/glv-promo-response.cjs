'use strict';
// Explicit HTTP compression bounds the actual serverless response body while
// retaining the normal JSON wire contract (fetch decodes Content-Encoding).
const {gzipSync}=require('node:zlib');
function send(req,res,payload){
 const raw=Buffer.from(JSON.stringify(payload));
 if(raw.length>64*1024*1024)return res.status(413).json({error:'Promo response exceeds bounded history budget'});
 const gzip=String(req.headers?.['accept-encoding']||'').split(',').some(s=>/^gzip(?:\s*;\s*q=(?:1(?:\.0*)?|0\.[0-9]*[1-9][0-9]*))?\s*$/i.test(s.trim()));
 const body=gzip?gzipSync(raw):raw;
 if(body.length>4*1024*1024)return res.status(413).json({error:'Promo response requires gzip or a narrower date range'});
 if(!gzip)return res.json(payload);
 res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Encoding','gzip');res.setHeader('Vary','Accept-Encoding');return res.end(body);
}
module.exports={send};
