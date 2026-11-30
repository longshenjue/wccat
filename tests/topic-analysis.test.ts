import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeTopicWithDeepSeek, buildFallbackTopicAnalysis, type TopicAnalysisTrace} from '../src/lib/topic-analysis';
import {buildDemoItems} from '../src/lib/demo-data';
import {buildTopicRanking} from '../src/lib/ranking';
import {SOURCES} from '../src/lib/sources';

const topic=buildTopicRanking(buildDemoItems(SOURCES))[0];
const analysis={summary:'真实 AI 摘要',detailedContent:'依据材料生成的完整分析。',outsiderContext:'话题的文化背景。',battle:{redLabel:'支持',blueLabel:'质疑',redScore:60,blueScore:40,redRationale:'支持依据',blueRationale:'质疑依据'},platformAnalyses:[...new Map(topic.occurrences.slice(0,10).map(item=>[item.sourceId,item])).values()].map(item=>({sourceId:item.sourceId,sourceName:item.sourceName,attitude:'来源中的具体观点',stance:'neutral',confidence:70,evidence:'标题与内容依据'}))};
const valid=JSON.stringify(analysis);

function setup(t:TestContext,contents:string[],finishReason='stop') {
 const key=process.env.DEEPSEEK_API_KEY;
 process.env.DEEPSEEK_API_KEY='test-key';
 t.after(()=>{if(key===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=key;});
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{
  const content=contents[Math.min(calls++,contents.length-1)];
  return new Response(JSON.stringify({choices:[{finish_reason:finishReason,message:{content}}]}),{status:200,headers:{'content-type':'application/json'}});
 });
 return ()=>calls;
}

test('malformed model JSON is retried and recovered analysis replaces the fallback',async t=>{
 const malformed='{"summary":"broken","platformAnalyses":[{} broken]}';
 const calls=setup(t,[malformed,valid]);
 const traces:TopicAnalysisTrace[]=[];
 const result=await analyzeTopicWithDeepSeek(topic,[],undefined,trace=>traces.push(trace));
 assert.equal(result.summary,analysis.summary);
 assert.notEqual(result.model,'local-rules');
 assert.equal(calls(),2);
 assert.equal(traces.at(-1)?.status,'ok');
 assert.match(JSON.stringify(traces[0].response),/broken/);
});
test('repeated invalid JSON stops after two attempts and retains failed content',async t=>{
 const calls=setup(t,['{"summary":']);
 const traces:TopicAnalysisTrace[]=[];
 const result=await analyzeTopicWithDeepSeek(topic,[],undefined,trace=>traces.push(trace));
 assert.equal(result.model,'local-rules');
 assert.equal(calls(),2);
 assert.equal(traces.at(-1)?.usedFallback,true);
 assert.match(JSON.stringify(traces.at(-1)?.response),/summary/);
});
test('blank content retries rather than treating whitespace as valid analysis',async t=>{
 const calls=setup(t,['   ',valid]);
 const result=await analyzeTopicWithDeepSeek(topic);
 assert.equal(result.summary,analysis.summary);
 assert.equal(calls(),2);
});
test('an empty JSON object cannot masquerade as successful AI analysis',async t=>{
 const calls=setup(t,['{}',valid]);
 const result=await analyzeTopicWithDeepSeek(topic);
 assert.equal(result.summary,analysis.summary);
 assert.equal(calls(),2);
});
test('truncated completion is never saved as successful analysis',async t=>{
 const calls=setup(t,[valid],'length');
 const traces:TopicAnalysisTrace[]=[];
 const result=await analyzeTopicWithDeepSeek(topic,[],undefined,trace=>traces.push(trace));
 assert.equal(result.model,'local-rules');
 assert.equal(calls(),2);
 assert.match(traces.at(-1)?.status??'',/truncated/);
});

for (const [name, partial] of [
 ['missing cultural context', {...analysis,outsiderContext:''}],
 ['empty battle', {...analysis,battle:{}}],
 ['invalid platform entry', {...analysis,platformAnalyses:[null]}],
 ['missing platform analysis', {...analysis,platformAnalyses:[]}],
 ['missing battle rationale', {...analysis,battle:{...analysis.battle,redRationale:''}}]
] as const) {
 test(`usable story survives optional field errors: ${name}`,async t=>{
  const calls=setup(t,[JSON.stringify(partial)]);
  const result=await analyzeTopicWithDeepSeek(topic);
  assert.equal(result.summary,analysis.summary);
  assert.equal(result.detailedContent,analysis.detailedContent);
  assert.equal(calls(),1);
  assert.equal(result.analysisState,'partial');
  assert.ok(result.validationWarnings?.length);
 });
}
test('production Chinese neutral stances preserve the entire story without a second request',async t=>{
 const calls=setup(t,[JSON.stringify({...analysis,platformAnalyses:analysis.platformAnalyses.map(row=>({...row,stance:'中立'}))})]);
 const result=await analyzeTopicWithDeepSeek(topic);
 assert.equal(calls(),1);
 assert.equal(result.detailedContent,analysis.detailedContent);
 assert.ok(result.platformAnalyses.every(row=>row.stance==='neutral'));
 assert.equal(result.analysisState,'ready');
});
test('free-text stances and qualitative confidence cannot discard prose or invent platform certainty',async t=>{
 const calls=setup(t,[JSON.stringify({...analysis,platformAnalyses:analysis.platformAnalyses.map(row=>({...row,stance:'中性偏审视',confidence:'low'}))})]);
 const traces:TopicAnalysisTrace[]=[];
 const result=await analyzeTopicWithDeepSeek(topic,[],undefined,trace=>traces.push(trace));
 assert.equal(calls(),1);
 assert.equal(result.detailedContent,analysis.detailedContent);
 assert.equal(result.analysisState,'partial');
 assert.deepEqual(result.platformAnalyses,[]);
 assert.match(result.validationWarnings?.join(' ')??'',/platformAnalyses\[0\]/);
 assert.equal(traces.at(-1)?.status,'partial-analysis');
});
test('core-field correction names the actual rejected field',async t=>{
 setup(t,[JSON.stringify({...analysis,detailedContent:''}),valid]);
 const traces:TopicAnalysisTrace[]=[];
 await analyzeTopicWithDeepSeek(topic,[],undefined,trace=>traces.push(trace));
 assert.match(traces[0].error??'',/detailedContent/);
 assert.match(JSON.stringify(traces[1].request),/detailedContent/);
});
test('usable body survives a missing summary without an extra model request',async t=>{
 const calls=setup(t,[JSON.stringify({...analysis,summary:''})]);
 const result=await analyzeTopicWithDeepSeek(topic);
 assert.equal(calls(),1);
 assert.equal(result.detailedContent,analysis.detailedContent);
 assert.equal(result.summary,'');
 assert.equal(result.analysisState,'partial');
 assert.match(result.validationWarnings?.join(' ')??'',/summary/);
});
test('fallback has no made-up prose, platform confidence or attitude proportions',()=>{
 const result=buildFallbackTopicAnalysis(topic);
 assert.equal(result.analysisState,'unavailable');
 assert.equal(result.battleAvailable,false);
 assert.equal(result.battle.redScore,0);
 assert.equal(result.battle.blueScore,0);
 assert.equal(result.detailedContent,'');
 assert.deepEqual(result.platformAnalyses,[]);
});
test('unavailable AI still retains acquired article bodies and never revives an old heuristic battle',async t=>{
 const key=process.env.DEEPSEEK_API_KEY;
 delete process.env.DEEPSEEK_API_KEY;
 t.after(()=>{if(key!==undefined)process.env.DEEPSEEK_API_KEY=key;});
 const articles=[{sourceId:'reporting',sourceName:'原始报道',title:topic.title,url:'https://example.test/news/1',text:'这是已经取得的报道正文，不依赖 AI 服务。'}];
 const previous={...buildFallbackTopicAnalysis(topic),battle:{...analysis.battle,redScore:35,blueScore:65}};
 const result=await analyzeTopicWithDeepSeek(topic,articles,previous);
 assert.deepEqual(result.sourceArticles,articles);
 assert.equal(result.battleAvailable,false);
 assert.equal(result.battle.redScore,0);
});
test('real zero endpoints and confidence survive without invented minimums',async t=>{
 setup(t,[JSON.stringify({...analysis,battle:{...analysis.battle,redScore:0,blueScore:100},platformAnalyses:analysis.platformAnalyses.map(row=>({...row,confidence:0}))})]);
 const result=await analyzeTopicWithDeepSeek(topic);
 assert.equal(result.battle.redScore,0);
 assert.equal(result.battle.blueScore,100);
 assert.equal(result.platformAnalyses[0].confidence,0);
});

test('missing comparison rationales cannot erase valid AI labels and scores',async t=>{
 setup(t,[JSON.stringify({...analysis,battle:{redLabel:'程序公正',blueLabel:'问责诉求',redScore:65,blueScore:35}})]);
 const result=await analyzeTopicWithDeepSeek(topic);
 assert.equal(result.battleAvailable,true);
 assert.equal(result.battle.redScore,65);assert.equal(result.battle.blueScore,35);
 assert.equal(result.battle.redRationale,'');assert.equal(result.analysisState,'partial');
});
