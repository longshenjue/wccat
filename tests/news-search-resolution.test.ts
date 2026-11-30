import test from 'node:test';
import assert from 'node:assert/strict';
import {searchResearchSources} from '../src/lib/topic-sharing/research/search';
import {resolveGoogleNewsHit} from '../src/lib/topic-sharing/research/google-news';
import {resolvePublicGoogleNews} from '../src/lib/topic-sharing/research/public-fetch';

const token='CBMiaEFVX3lxTE9CMmhOZU1Wa2phTmh3bTVRakNDUTFLUGJmd1JrSC1RdWJZbmFBYWhZdTNia292THZybFdDMnNVY00xd1pVNkVMWGNRZUI5bDBNYkZSWHdRYkNtckF0NkNXa05KX21HN3hx';
const googleUrl='https://news.google.com/rss/articles/'+token+'?oc=5';
const article='https://www.chinanews.com.cn/gn/2026/11-30/10740108.shtml';
const wrapper='<html><body><c-wiz data-n-a-id="'+token+'" data-n-a-ts="1796035424" data-n-a-sg="AdwtSYOw6DWdCK_Q-tLMqajxZCV2"></c-wiz></body></html>';
const rpc=")]}'\n\n"+JSON.stringify([['wrb.fr','Fbv4je',JSON.stringify(['garturlres',article,1]),null,null,null,'generic'],['di',9]]);
const hit={title:'中国人真是“走到哪种到哪” - 中国新闻网',url:googleUrl,snippet:'聚合页摘要不是原文',publishedAt:'2026-11-30T08:00:00Z'};

test('opaque Google RSS URLs resolve through public client response to publisher URL without becoming article bodies',async()=>{
 let posts=0;
 const result=await resolveGoogleNewsHit(hit,{read:async url=>({url,text:wrapper,contentType:'text/html'}),post:async(url,body)=>{
  posts++;assert.equal(url,'https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je');
  const request=JSON.parse(new URLSearchParams(body).get('f.req')!);assert.equal(request[0][0][0],'Fbv4je');
  const args=JSON.parse(request[0][0][1]);assert.equal(args[0],'garturlreq');assert.equal(args[2],token);assert.equal(args[3],1796035424);
  return {url,text:rpc,contentType:'application/json'};
 }});
 assert.equal(result?.url,article);assert.equal(result?.publishedAt,hit.publishedAt);assert.equal(posts,1);
});

test('Google-only current RSS hits remain usable when Bing redirects fail; resolved Google success avoids wasted Bing chains',async()=>{
 const old=process.env.BRAVE_SEARCH_API_KEY;delete process.env.BRAVE_SEARCH_API_KEY;
 try{
  const diagnostics:string[]=[],reads:string[]=[];
  const hits=await searchResearchSources({query:'中国人真是“走到哪种到哪”',purpose:'event',language:'zh',date:'2026-11-30'},{
   signal:AbortSignal.timeout(1000),onApiRequest(){},onDiagnostic:message=>diagnostics.push(message),
   read:async url=>{reads.push(url);if(url.includes('bing.com'))throw Error('Research redirect limit');return {url,contentType:'text/xml',text:url.includes('/rss/search?')?'<rss><channel><item><title>'+hit.title+'</title><link>'+googleUrl.replaceAll('&','&amp;')+'</link><pubDate>Mon, 30 Nov 2026 08:00:00 GMT</pubDate></item></channel></rss>':wrapper};},
   post:async url=>({url,text:rpc,contentType:'application/json'})
  });
  assert.deepEqual(hits.map(row=>row.url),[article]);assert.equal(reads.some(url=>url.includes('bing.com')),false);
  assert.ok(diagnostics.some(message=>message.includes('Google')&&message.includes('1')));
 }finally{if(old===undefined)delete process.env.BRAVE_SEARCH_API_KEY;else process.env.BRAVE_SEARCH_API_KEY=old;}
});

test('failed providers report failure and unresolved wrappers instead of claiming genuine empty search',async()=>{
 const old=process.env.BRAVE_SEARCH_API_KEY;delete process.env.BRAVE_SEARCH_API_KEY;
 try{
  const diagnostics:string[]=[];
  const hits=await searchResearchSources({query:'测试',purpose:'event',language:'zh'},{signal:AbortSignal.timeout(1000),onApiRequest(){},onDiagnostic:message=>diagnostics.push(message),read:async()=>{throw Error('Research redirect limit');}});
  assert.deepEqual(hits,[]);assert.ok(diagnostics.some(message=>message.includes('Google')&&message.includes('失败')));assert.ok(diagnostics.some(message=>message.includes('Bing')&&message.includes('跳转')));
 }finally{if(old===undefined)delete process.env.BRAVE_SEARCH_API_KEY;else process.env.BRAVE_SEARCH_API_KEY=old;}
});

test('resolver rejects challenge pages and unsafe/aggregator RPC targets',async()=>{
 let posts=0;
 assert.equal(await resolveGoogleNewsHit(hit,{read:async url=>({url,text:'<title>Verify you are human</title>',contentType:'text/html'}),post:async()=>{posts++;throw Error('must not post');}}),undefined);assert.equal(posts,0);
 for(const url of ['https://127.0.0.1/private','https://news.google.com/articles/other','http://www.example.com/story']){
  assert.equal(await resolveGoogleNewsHit(hit,{read:async target=>({url:target,text:wrapper,contentType:'text/html'}),post:async target=>({url:target,text:")]}'\n"+JSON.stringify([['wrb.fr','Fbv4je',JSON.stringify(['garturlres',url,1])]]),contentType:'application/json'})}),undefined);
 }
});

test('public Google POST preserves pinned public DNS checks, counts requests and refuses redirects or arbitrary endpoints',async()=>{
 const endpoint='https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je';let requests=0,sockets=0;
 await assert.rejects(resolvePublicGoogleNews(endpoint,'f.req=x',{onRequest(){requests++;},resolve:async()=>[{address:'127.0.0.1',family:4}],request:async()=>{sockets++;return new Response(rpc);}}),/DNS/);
 assert.equal(requests,1);assert.equal(sockets,0);
 await assert.rejects(resolvePublicGoogleNews('https://example.com/submit','x'),/Unsupported/);
 await assert.rejects(resolvePublicGoogleNews(endpoint,'x'.repeat(16001)),/Unsupported/);
 await assert.rejects(resolvePublicGoogleNews(endpoint,'f.req=x',{resolve:async()=>[{address:'8.8.8.8',family:4}],request:async(url,address,_signal,body)=>{
  assert.equal(url.href,endpoint);assert.equal(address.address,'8.8.8.8');assert.deepEqual(body,{method:'POST',body:'f.req=x'});return new Response(null,{status:302,headers:{location:'https://example.com/collect'}});
 }}),/redirect/);
});

test('two queries reuse resolved Google publishers and leave the shared request budget for real bodies',async()=>{
 const old=process.env.BRAVE_SEARCH_API_KEY;delete process.env.BRAVE_SEARCH_API_KEY;
 try{
  let requests=0,posts=0;
  const resolvedGoogleUrls=new Map<string,string>();
  const options={signal:AbortSignal.timeout(1000),resolvedGoogleUrls,onApiRequest(){requests++;},
   read:async(url:string)=>{requests++;return {url,contentType:'text/xml',text:url.includes('/rss/search?')?'<rss><channel>'+[0,1,2].map(i=>'<item><title>Current event '+i+'</title><link>https://news.google.com/rss/articles/'+token+i+'</link><pubDate>Mon, 30 Nov 2026 08:00:00 GMT</pubDate></item>').join('')+'</channel></rss>':wrapper};},
   post:async(url:string,body:string)=>{posts++;const args=JSON.parse(JSON.parse(new URLSearchParams(body).get('f.req')!)[0][0][1]);const id=String(args[2]).at(-1);return {url,text:")]}'\n"+JSON.stringify([['wrb.fr','Fbv4je',JSON.stringify(['garturlres','https://www.example.com/article/'+id,1])]]),contentType:'application/json'};}
  };
  for(const query of ['标题查询','更短的标题'])assert.equal((await searchResearchSources({query,purpose:'event',language:'zh',date:'2026-11-30'},options)).length,3);
  assert.equal(posts,3);assert.equal(requests,8);assert.equal(resolvedGoogleUrls.size,3);
 }finally{if(old===undefined)delete process.env.BRAVE_SEARCH_API_KEY;else process.env.BRAVE_SEARCH_API_KEY=old;}
});
