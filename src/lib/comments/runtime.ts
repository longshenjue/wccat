import {getDb,readTopicAnalysesForDate,saveTopicAnalysisToDb,writeGeneration} from '../db';
import {buildFallbackTopicAnalysis,type TopicAnalysis} from '../topic-analysis';
import type {DailySnapshot} from '../types';
import {CommentCollector} from './collector';
import {CommentClassifier} from './classifier';
import {guardedWrite} from '../maintenance';
import type {CommentExamples,CommentLog} from './types';
import {visibleCommentQuotes} from './selection';
import {analysisHasBattle} from '../analysis-state';
import {discoverHourlyTopicDiscussions,isCurrentHourlySnapshot} from '../hourly-reporting';
import {MaintenanceError} from '../maintenance';
import type {TopicReaderComment} from '../topic-sharing/types';
import {topicReaderComments} from '../topic-sharing/readers';
import {resolveCommentThread} from './adapters';
export function commentTopicLimit(){const n=Number(process.env.WCCAT_COMMENT_TOPICS??10);return Number.isFinite(n)?Math.min(20,Math.max(0,Math.floor(n))):10;}
export async function enrichTopicComments(topic:{title:string;occurrences:Array<{sourceId:string;url:string}>},analysis:TopicAnalysis,log?:CommentLog,options:{discover?:()=>Promise<Array<{sourceId:string;url:string}>>}={}):Promise<TopicAnalysis>{
 if(process.env.WCCAT_COMMENTS_ENABLED==='false'||process.env.WCCAT_COMMENTS_ENABLED==='0'||commentTopicLimit()===0){log?.('info','评论采集已关闭，未请求。');return analysis;}
 const db=getDb(),limit=Number(process.env.WCCAT_COMMENT_DAILY_LIMIT??100);
 const collector=new CommentCollector(db,{dailyLimit:Number.isFinite(limit)?limit:100,log});
 let sample=await collector.collect(topic.occurrences);
 if(!sample.comments.length&&options.discover){
  log?.('info','原帖未取得评论，正在限量补查同话题的其他讨论原帖。');
  try{
   const attempted=new Set<string>();
   for(const link of topic.occurrences.slice(0,30)){const thread=resolveCommentThread(link);if(thread)attempted.add(thread.key);if(attempted.size===2)break;}
   const extra=(await options.discover()).filter(link=>{const thread=resolveCommentThread(link);if(!thread||attempted.has(thread.key))return false;attempted.add(thread.key);return true;}).slice(0,2);
   if(extra.length){const additional=await collector.collect(extra);sample={comments:additional.comments,runIds:[...sample.runIds,...additional.runIds]};}
  }catch(error){if(error instanceof MaintenanceError)throw error;log?.('warn','其他讨论原帖补查未完成，保留已有材料。');}
 }
 let selected:CommentExamples|undefined;
 if(process.env.DEEPSEEK_API_KEY&&analysisHasBattle(analysis)){
  try{selected=await new CommentClassifier(db,{log}).classify(sample,analysis.battle,topic.title);}
  catch(error){if(error instanceof MaintenanceError)throw error;log?.('warn','评论分类未完成，真实原话仍保留。');}
 }
 const commentExamples=selected??analysis.commentExamples;
 const translated=new Map([commentExamples?.red,commentExamples?.blue].filter((row):row is NonNullable<typeof row>=>!!row).map(row=>[row.id,row]));
 const readerComments:TopicReaderComment[]=sample.comments.length
  ?[...sample.comments].sort((a,b)=>(b.likes??-1)-(a.likes??-1)||a.rank-b.rank).slice(0,2).map(row=>{
   const translation=translated.get(row.id);
   return {...row,...(translation?.text===row.text?{englishText:translation.englishText,englishIsExcerpt:translation.englishIsExcerpt}:{}),...(selected?.red?.id===row.id?{side:'red' as const}:selected?.blue?.id===row.id?{side:'blue' as const}:{})};
  })
  :analysis.readerComments??[];
 const observed=topicReaderComments({readerComments});
 const chineseCount=observed.length||visibleCommentQuotes(commentExamples,analysis.battle,'zh').length;
 const englishCount=observed.length?observed.filter(row=>row.englishText?.trim()&&!/\p{Script=Han}/u.test(row.englishText)).length:visibleCommentQuotes(commentExamples,analysis.battle,'en').length;
 log?.('info',`本轮取得 ${sample.comments.length} 条；可展示中文 ${chineseCount} 条、英文 ${englishCount} 条${!selected&&analysis.commentExamples?'（沿用已保存评论，未冒称新采集）':''}${observed.length&&!selected?'（保留真实原话，未强行分类）':''}。`);
 return {...analysis,commentExamples,readerComments};
}
/** Extra examples do not require running full topic analysis for every ranked item. */
export async function precomputeCommentExamples(snapshot:DailySnapshot,supplementalLinks:Record<string,Array<{sourceId:string;url:string}>>={}){
 if(process.env.WCCAT_COMMENTS_ENABLED==='false'||process.env.WCCAT_COMMENTS_ENABLED==='0'||!isCurrentHourlySnapshot(snapshot))return;
 const generation=writeGeneration(),existing=readTopicAnalysesForDate(snapshot.date);
 for(const topic of snapshot.topics.slice(0,commentTopicLimit())){
  const log:CommentLog=(level,message)=>console[level](`[WcCAT][comments] #${topic.rank} ${message}`);
  const analysis=existing[topic.id]??buildFallbackTopicAnalysis(topic),enriched=await enrichTopicComments({...topic,occurrences:[...(supplementalLinks[topic.id]??[]),...topic.occurrences]},analysis,log,{discover:()=>discoverHourlyTopicDiscussions(topic,snapshot,{log})});
  if(enriched.commentExamples||analysis.commentExamples||enriched.readerComments?.length)guardedWrite(getDb(),()=>{
   // Comments must not overwrite a newer analysis produced while collection/translation was running.
   const current=readTopicAnalysesForDate(snapshot.date)[topic.id];
   if(JSON.stringify(current)!==JSON.stringify(existing[topic.id]))return;
   saveTopicAnalysisToDb(snapshot.date,topic.id,enriched,generation,snapshot.evidenceRunIds,{topic});
  },generation);
 }
}
