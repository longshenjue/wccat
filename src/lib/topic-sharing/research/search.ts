import {parseEncyclopediaSearch,parseSearchFeed} from './discovery';
import {readResearchResponseText,resolvePublicGoogleNews,safeResearchUrl} from './public-fetch';
import {resolveGoogleNewsHit} from './google-news';
import type {ResearchHit,ResearchQuery,ResearchRead} from './types';

type Options={read:(url:string)=>Promise<ResearchRead>;post?:(url:string,body:string)=>Promise<ResearchRead>;fetch?:typeof fetch;signal:AbortSignal;onApiRequest:()=>void;maxResolvedGoogleHits?:number;resolvedGoogleUrls?:Map<string,string>;onDiagnostic?:(message:string,level?:'info'|'warn')=>void};
const failureReason=(error:unknown)=>{const message=error instanceof Error?error.message:'';return /redirect/i.test(message)?'跳转超过上限':/HTTP \d{3}/.exec(message)?.[0]??(/timeout|abort/i.test(message)?'读取超时':/limit/i.test(message)?'达到请求或大小上限':'网络或格式异常');};
/** Fixed discovery endpoints only. A configured API is optional; public fallbacks do not require credentials. */
export async function searchResearchSources(query:ResearchQuery,options:Options):Promise<ResearchHit[]>{
 const terms=query.query.replace(/(?:是什么原因|原因是什么|怎么回事|原因)(?=\s|$)/gu,'').replace(/([A-Za-z]+股)(?=\p{Script=Han})/gu,'$1 ').trim();
 const queryText=terms+(query.date&&!terms.includes(query.date)?' '+query.date:'');
 let apiHits:ResearchHit[]=[];
 const key=process.env.BRAVE_SEARCH_API_KEY;
 if(key){
  try{
   options.onApiRequest();const signal=AbortSignal.any([options.signal,AbortSignal.timeout(8000)]);
   const response=await (options.fetch??fetch)(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(queryText)}&count=8`,{redirect:'error',signal,headers:{accept:'application/json','X-Subscription-Token':key}});
   if(!response.ok){await response.body?.cancel();throw new Error('Search API unavailable');}
   const data=JSON.parse(await readResearchResponseText(response,signal,200_000)) as {web?:{results?:Array<{url:string;title:string;description?:string}>}};
   const hits=(data.web?.results??[]).slice(0,8).flatMap(hit=>{try{return [{title:hit.title,url:safeResearchUrl(hit.url).href,snippet:hit.description??''}];}catch{return [];}});
   if(query.purpose==='background'&&hits.length)return hits;
   apiHits=hits;
  }catch(error){options.onDiagnostic?.(`Brave 检索失败：${failureReason(error)}。`);}
 }
 if(query.purpose==='background')return parseEncyclopediaSearch((await options.read(`https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=4&srsearch=${encodeURIComponent(query.query)}`)).text);
 const zh=query.language==='zh'||/\p{Script=Han}/u.test(query.query);
 const current=(hits:ResearchHit[])=>hits.filter(hit=>!query.date||!hit.publishedAt||(Date.parse(hit.publishedAt)>=Date.parse(query.date)-3*86400_000&&Date.parse(hit.publishedAt)<Date.parse(query.date)+2*86400_000));
 const currentApiHits=current(apiHits);
 if(currentApiHits.length)return currentApiHits.slice(0,12);
 const locale=zh?'hl=zh-CN&gl=CN&ceid=CN:zh-Hans':'hl=en-US&gl=US&ceid=US:en';
 const googleUrl=`https://news.google.com/rss/search?${locale}&q=${encodeURIComponent(queryText)}`;
 const feed=async(url:string)=>{
  const response=await options.read(url);
  if(!/<rss\b|<feed\b/i.test(response.text))throw new Error('Search response is not RSS');
  return current(parseSearchFeed(response.text));
 };
 let google:ResearchHit[]=[];
 try{google=await feed(googleUrl);}catch(error){options.onDiagnostic?.(`Google 新闻索引读取失败：${failureReason(error)}。`);}
 const direct=google.filter(hit=>new URL(hit.url).hostname!=='news.google.com'),resolved:ResearchHit[]=[];
 // Three public redirect resolutions with an explicit locale use seven requests
 // per query, leaving room in the 20-request budget for publisher article reads.
 const resolveLimit=Number.isFinite(options.maxResolvedGoogleHits)?Math.max(1,Math.min(3,Math.floor(options.maxResolvedGoogleHits!))):3;
 for(const hit of google.filter(hit=>new URL(hit.url).hostname==='news.google.com').slice(0,resolveLimit)){
  if(options.signal.aborted)break;
  try{
   const cacheKey=new URL(hit.url).pathname,cached=options.resolvedGoogleUrls?.get(cacheKey);
   if(cached){resolved.push({...hit,url:cached});continue;}
   const result=await resolveGoogleNewsHit(hit,{
    read:options.read,
    post:options.post?async(url,body)=>{options.onApiRequest();return options.post!(url,body);}
     :(url,body)=>resolvePublicGoogleNews(url,body,{signal:options.signal,onRequest:options.onApiRequest,maxBytes:200_000})
   });
   if(result){resolved.push(result);options.resolvedGoogleUrls?.set(cacheKey,result.url);}else options.onDiagnostic?.('Google 新闻原文链接未能还原，未将聚合页计作正文候选。');
  }catch(error){options.onDiagnostic?.(`Google 新闻原文链接还原失败：${failureReason(error)}。`);}
 }
 options.onDiagnostic?.(`Google 新闻：索引 ${google.length} 条，可用原文链接 ${direct.length+resolved.length} 条。`,'info');
 const available=[...direct,...resolved];
 if(available.length)return [...new Map(available.map(hit=>[hit.url,hit])).values()].slice(0,12);
 // Failed aggregator resolution is distinct from an empty search. Independent
 // Bing indexes remain a fallback, rather than consuming redirects on success.
 const markets=zh?['zh-CN','en-US']:['en-US','en-GB'];
 const results=await Promise.allSettled(markets.map(async market=>{
  try{return await feed(`https://www.bing.com/news/search?format=rss&mkt=${market}&q=${encodeURIComponent(queryText)}`);}
  catch(error){options.onDiagnostic?.(`Bing 新闻 ${market} 检索失败：${failureReason(error)}。`);return [];}
 }));
 const combined=results.flatMap(result=>result.status==='fulfilled'?result.value:[]);
 return [...new Map(combined.map(hit=>[hit.url,hit])).values()].sort((a,b)=>(Date.parse(b.publishedAt??'')||0)-(Date.parse(a.publishedAt??'')||0)).slice(0,12);
}
