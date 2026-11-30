import type {ArticleContext} from './fulltext';
import type {DailySnapshot,TopicGroup} from './types';
import type {TopicShareSource} from './topic-sharing/types';
import {researchTopicShare} from './topic-sharing/research';
import {discoverTopicDiscussions} from './topic-sharing/discussions';
import {resolveCommentThread} from './comments/adapters';
import type {CommentLog} from './comments/types';

type CommentLink={sourceId:string;url:string};
type Options={
 now?:()=>number;log?:CommentLog;commentsEnabled?:boolean;
 research?:(source:TopicShareSource)=>Promise<TopicShareSource>;
 discover?:(source:TopicShareSource,signal:AbortSignal,log?:CommentLog)=>Promise<CommentLink[]>;
};

function hourlyReportingSource(topic:TopicGroup,snapshot:Pick<DailySnapshot,'date'|'generatedAt'>):TopicShareSource{
 const direct=(row:TopicGroup['occurrences'][number])=>!/(?:baidu\.com\/s\?|s\.weibo\.com|\/search[/?]|\/hot\/)/i.test(row.url);
 const occurrences=[...topic.occurrences].sort((a,b)=>Number(direct(b))-Number(direct(a))||Number(a.contentType==='topic')-Number(b.contentType==='topic'));
 return {
  ref:{kind:'hourly',snapshot:snapshot.date,version:'reporting',key:`t:${topic.rank}`},sourceKey:topic.id,fingerprint:'hourly-reporting',
  date:snapshot.date.slice(0,10),observedAt:snapshot.generatedAt,topicId:topic.id,title:topic.title,
  // Ranking summaries are local templates, not independent evidence for event matching.
  summary:'',detail:'',context:'',categories:topic.categories,rank:topic.rank,signal:topic.signal,
  links:occurrences.slice(0,10).map(({sourceId,sourceName,title,url})=>({sourceId,sourceName,title,url}))
 };
}

/** Called after original threads produced no sample, including gated/403 originals. */
export async function discoverHourlyTopicDiscussions(topic:TopicGroup,snapshot:Pick<DailySnapshot,'date'|'generatedAt'>,options:Options={}){
 if(!isCurrentHourlySnapshot(snapshot,(options.now??Date.now)()))return [];
 return (options.discover??discoverTopicDiscussions)(hourlyReportingSource(topic,snapshot),AbortSignal.timeout(15000),options.log);
}

/** A retry of an old report must not silently attach today's reporting or comments. */
export function isCurrentHourlySnapshot(snapshot:Pick<DailySnapshot,'generatedAt'>,now=Date.now()){
 const observed=Date.parse(snapshot.generatedAt),age=now-observed;
 return Number.isFinite(observed)&&age>=-5*60_000&&age<=36*3600_000;
}

/** Only the configured analysis shortlist calls this bounded reporting workflow. */
export async function prepareHourlyTopicReporting(topic:TopicGroup,snapshot:Pick<DailySnapshot,'date'|'generatedAt'>,options:Options={}):Promise<{articleContexts:ArticleContext[];commentLinks:CommentLink[]}>{
 const empty={articleContexts:[],commentLinks:[]};
 if(!isCurrentHourlySnapshot(snapshot,(options.now??Date.now)())){
  options.log?.('info','历史采样不补抓当前正文或讨论，保留当时材料。');return empty;
 }
 const source=hourlyReportingSource(topic,snapshot);
 let researched=source;
 try{
  researched=await (options.research??(value=>researchTopicShare(value,{
   log:options.log,
   // Hourly collection has a predictable public-search budget and needs no extra paid query-planning call.
   // The research runner adds the exact original headline + report date itself.
   // A shorter second query tolerates conversational and multi-clause hotlist titles.
   plan:async()=>({questions:[],queries:[{query:`${topic.title.replace(/[“”「」『』"']/gu,'').split(/[，,。！？!?：:]/u).filter(Boolean).slice(0,2).join(' ').slice(0,60)} 新闻`,purpose:'event',language:'zh'}]})
  })))(source);
 }catch{options.log?.('warn','小时报正文补查未完成，继续保存已有材料。');}
 const articleContexts=(researched.research?.documents??[]).filter(doc=>doc.purpose==='event').slice(0,4).map(doc=>({
  sourceId:'reporting',sourceName:doc.publisher,title:doc.title,url:doc.url,text:doc.text.slice(0,6000)
 }));
 const commentLinks:CommentLink[]=[];
 const add=(links:CommentLink[])=>{for(const link of links){const thread=resolveCommentThread(link);if(thread&&!commentLinks.some(old=>old.url===thread.articleUrl))commentLinks.push({sourceId:thread.sourceId,url:thread.articleUrl});}};
 if(options.commentsEnabled!==false){
  add(researched.research?.threadCandidates??[]);
 }
 options.log?.('info',`小时报材料：${articleContexts.length} 篇事件正文，${commentLinks.length} 个补充原帖入口。`);
 return {articleContexts,commentLinks:commentLinks.slice(0,6)};
}
