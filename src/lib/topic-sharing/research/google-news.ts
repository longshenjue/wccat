import {safeResearchUrl} from './public-fetch';
import type {ResearchHit,ResearchRead} from './types';

type Options={read:(url:string)=>Promise<ResearchRead>;post:(url:string,body:string)=>Promise<ResearchRead>};
const publisherUrl=(value:string)=>{try{const url=safeResearchUrl(value);return /(?:^|\.)google\.com$/i.test(url.hostname)?undefined:url.href;}catch{return;}};

/** Resolve the same public article redirect used by the Google News client.
 * Wrapper HTML and RSS descriptions are never accepted as publisher bodies. */
export async function resolveGoogleNewsHit(hit:ResearchHit,options:Options):Promise<ResearchHit|undefined>{
 const url=safeResearchUrl(hit.url);
 if(url.hostname!=='news.google.com')return hit;
 const id=/^\/(?:rss\/)?articles\/([A-Za-z0-9_-]{16,2048})$/.exec(url.pathname)?.[1];if(!id)return;
 // Supplying a supported locale avoids Google's automatic region redirect,
 // leaving the shared request budget for actual publisher bodies.
 url.searchParams.set('hl','zh-CN');url.searchParams.set('gl','CN');url.searchParams.set('ceid','CN:zh-Hans');
 const page=await options.read(url.href),redirected=publisherUrl(page.url);
 if(redirected)return {...hit,url:redirected};
 const timestamp=page.text.match(/\bdata-n-a-ts="(\d{1,16})"/)?.[1],signature=page.text.match(/\bdata-n-a-sg="([A-Za-z0-9_-]{8,256})"/)?.[1];
 if(!timestamp||!signature||/verify you are human|access denied|请完成安全验证/i.test(page.text.slice(0,2000)))return;
 const args=['garturlreq',[['X','X',['X','X'],null,null,1,1,'US:en',null,1,null,null,null,null,null,0,1],'X','X',1,[1,1,1],1,1,null,0,0,null,0],id,Number(timestamp),signature];
 const body=new URLSearchParams({'f.req':JSON.stringify([[['Fbv4je',JSON.stringify(args),null,'generic']]])}).toString();
 const response=await options.post('https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je',body);
 // The response contains an anti-XSSI prefix and one framed JSON record.
 const record=/\["wrb\.fr","Fbv4je",("(?:\\.|[^"\\])*")/.exec(response.text)?.[1];
 if(!record)return;
 try{
  const decoded=JSON.parse(JSON.parse(record)) as unknown;
  if(!Array.isArray(decoded)||decoded[0]!=='garturlres'||typeof decoded[1]!=='string')return;
  const resolved=publisherUrl(decoded[1]);if(resolved)return {...hit,url:resolved};
 }catch{/* A changed public response format is an unavailable URL, not evidence. */}
}
