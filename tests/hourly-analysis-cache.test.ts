import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase,snapshot,report} from './helpers/data-fixtures';
import {analysisHasBattle} from '../src/lib/analysis-state';

test('legacy generated partials upgrade once and failed repairs retain saved prose and comparison',async()=>{
 const ctx=await testDatabase(),oldKey=process.env.DEEPSEEK_API_KEY,oldComments=process.env.WCCAT_COMMENTS_ENABLED,oldFetch=globalThis.fetch;
 process.env.DEEPSEEK_API_KEY='offline-cache-check';process.env.WCCAT_COMMENTS_ENABLED='false';
 try{
  const {precomputeTopicAnalyses}=await import('../src/lib/precompute');
  const snap=snapshot('2026-11-30-18',new Date().toISOString()),topic=snap.topics[0];ctx.saveSnapshotToDb(snap);
  const old={...report('2026-11-30').topics[0].aiAnalysis!,model:'deepseek-flash',analysisState:'partial' as const,battleAvailable:false};
  ctx.saveTopicAnalysisToDb(snap.date,topic.id,old);
  const body={sourceId:'reporting',sourceName:'报道媒体',title:topic.title,url:'https://www.news.cn/article/test',text:'已取得的真实报道正文。'};
  let research=0,calls=0;
  const options={prepareReporting:async()=>{research++;return {articleContexts:[body],commentLinks:[]};}};
  globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify({...old,battle:{redLabel:'程序公正',blueLabel:'问责诉求',redScore:60,blueScore:40},summary:'保留的摘要',detailedContent:'新的事件分析正文。'})}}]});};
  await precomputeTopicAnalyses(snap,1,options);
  const saved=ctx.readTopicAnalysesForDate(snap.date)[topic.id];
  assert.equal(calls,1);assert.equal(research,1);assert.equal(saved.detailedContent,'新的事件分析正文。');assert.equal(analysisHasBattle(saved),true);
  await precomputeTopicAnalyses(snap,1,options);
  assert.equal(calls,1,'the same corrected policy is cached; no endless partial retries');
  await precomputeTopicAnalyses(snap,1,{...options,force:true});
  assert.equal(calls,2,'an explicit force request can fill a cached partial');

  const later=snapshot('2026-11-30-20',new Date().toISOString());ctx.saveSnapshotToDb(later);
  const existing={...old,battleAvailable:true};ctx.saveTopicAnalysisToDb(later.date,later.topics[0].id,existing);
  let failedCalls=0;globalThis.fetch=async()=>{failedCalls++;return new Response('temporarily unavailable',{status:503});};
  await precomputeTopicAnalyses(later,1,options);
  const preserved=ctx.readTopicAnalysesForDate(later.date)[later.topics[0].id];
  assert.equal(preserved.detailedContent,existing.detailedContent);assert.deepEqual(preserved.battle,existing.battle);
  assert.deepEqual(preserved.sourceArticles,[body]);
  await precomputeTopicAnalyses(later,1,options);
  assert.equal(failedCalls,1,'an automatic policy upgrade is attempted once, including outages');
  await precomputeTopicAnalyses(later,1,{...options,force:true});
  assert.equal(failedCalls,2,'a user can explicitly retry an incomplete refresh');
 }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=oldKey;if(oldComments===undefined)delete process.env.WCCAT_COMMENTS_ENABLED;else process.env.WCCAT_COMMENTS_ENABLED=oldComments;ctx.close();}
});
