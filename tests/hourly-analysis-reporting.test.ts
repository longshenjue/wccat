import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase,snapshot,report} from './helpers/data-fixtures';

test('hourly shortlist persists reporting, AI prose and discovered neutral comments; failures retain bodies and concurrent newer analysis wins',async()=>{
 const ctx=await testDatabase(),previousFetch=globalThis.fetch,previousKey=process.env.DEEPSEEK_API_KEY,previousComments=process.env.WCCAT_COMMENTS_ENABLED,previousCommentLimit=process.env.WCCAT_COMMENT_TOPICS;
 process.env.DEEPSEEK_API_KEY='fixture-only';process.env.WCCAT_COMMENTS_ENABLED='false';process.env.WCCAT_COMMENT_TOPICS='1';
 try{
  const {precomputeTopicAnalyses}=await import('../src/lib/precompute');
  const successful=snapshot('2026-11-30-16',new Date().toISOString()),successTopic=successful.topics[0];
  successTopic.occurrences[0].url='https://www.baidu.com/s?wd=story';successTopic.occurrences[0].contentType='topic';
  successful.topics.push({...structuredClone(successTopic),id:'not-in-shortlist',rank:2});ctx.saveSnapshotToDb(successful);
  const body={sourceId:'reporting',sourceName:'原文媒体',title:'已核实的事件',url:'https://www.news.cn/article/current',text:'这是已取得的报道正文。'};
  let reportingCalls=0,aiCalls=0;
  let commentCalls=0;
  process.env.WCCAT_COMMENTS_ENABLED='true';
  globalThis.fetch=async(url,init)=>{
   if(String(url).startsWith('https://r.inews.qq.com/')){commentCalls++;return Response.json({ret:0,comments:{new:[{reply_id:'3',parentid:'3',reply_content:'希望看到更多原始资料。',agree_count:4}]}});}
   aiCalls++;const request=JSON.parse(String(init?.body));assert.deepEqual(JSON.parse(request.messages[1].content).articleContexts,[body]);
   return Response.json({choices:[{message:{content:JSON.stringify({summary:'基于已核实材料的摘要',detailedContent:'已核实报道中的事件细节。',outsiderContext:'',battle:null,platformAnalyses:[]})}}]});
  };
  await precomputeTopicAnalyses(successful,1,{prepareReporting:async()=>{reportingCalls++;return {articleContexts:[body],commentLinks:[{sourceId:'qq-news',url:'https://new.qq.com/rain/a/20261130A04GH902'}]};}});
  const complete=ctx.readTopicAnalysesForDate(successful.date);assert.equal(complete[successTopic.id].detailedContent,'已核实报道中的事件细节。');assert.deepEqual(complete[successTopic.id].sourceArticles,[body]);
  assert.equal(complete[successTopic.id].readerComments?.[0].text,'希望看到更多原始资料。');assert.equal(complete[successTopic.id].readerComments?.[0].side,undefined);
  assert.equal(complete['not-in-shortlist'],undefined);assert.equal(reportingCalls,1);assert.equal(aiCalls,1);assert.equal(commentCalls,1);
  const original=ctx.getDb().prepare('select payload from snapshots where date=?').get(successful.date) as {payload:string};assert.deepEqual(JSON.parse(original.payload),successful);

  process.env.WCCAT_COMMENTS_ENABLED='false';
  const snap=snapshot('2026-11-30-12',new Date().toISOString()),topic=snap.topics[0];ctx.saveSnapshotToDb(snap);
  reportingCalls=0;aiCalls=0;
  globalThis.fetch=async(_url,init)=>{
   aiCalls++;const request=JSON.parse(String(init?.body));assert.deepEqual(JSON.parse(request.messages[1].content).articleContexts,[body]);
   return new Response('service unavailable',{status:503});
  };
  await precomputeTopicAnalyses(snap,1,{prepareReporting:async()=>{reportingCalls++;return {articleContexts:[body],commentLinks:[]};}});
  assert.equal(reportingCalls,1);assert.equal(aiCalls,1);
  const saved=ctx.readTopicAnalysesForDate(snap.date);assert.equal(saved[topic.id].model,'local-rules');assert.deepEqual(saved[topic.id].sourceArticles,[body]);assert.equal(saved['not-in-shortlist'],undefined);

  const newer={...report('2026-11-30').topics[0].aiAnalysis!,summary:'另一任务已保存的新分析',model:'manual'};
  await precomputeTopicAnalyses(snap,1,{prepareReporting:async()=>{
   ctx.saveTopicAnalysisToDb(snap.date,topic.id,newer);return {articleContexts:[body],commentLinks:[]};
  }});
  assert.equal(ctx.readTopicAnalysesForDate(snap.date)[topic.id].summary,newer.summary);
  const stored=ctx.getDb().prepare('select payload from snapshots where date=?').get(snap.date) as {payload:string};assert.deepEqual(JSON.parse(stored.payload),snap);
 }finally{
  globalThis.fetch=previousFetch;
  if(previousKey===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=previousKey;
  if(previousComments===undefined)delete process.env.WCCAT_COMMENTS_ENABLED;else process.env.WCCAT_COMMENTS_ENABLED=previousComments;
  if(previousCommentLimit===undefined)delete process.env.WCCAT_COMMENT_TOPICS;else process.env.WCCAT_COMMENT_TOPICS=previousCommentLimit;
  ctx.close();
 }
});
