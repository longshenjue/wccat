import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {TopicWorkbench} from '../src/components/topic-workbench';
import {DailyWorkbench} from '../src/components/daily-workbench';
import {snapshot, report} from './helpers/data-fixtures';
import type {TopicAnalysis} from '../src/lib/topic-analysis';

function hourly(analysis?:TopicAnalysis, description?:string) {
 const data=snapshot('2026-11-30-16');
 if(description)data.topics[0].occurrences[0].description=description;
 return renderToStaticMarkup(createElement(TopicWorkbench,{
  digest:data.digest,generatedAt:data.generatedAt,rawItemCount:1,selectedDate:data.date,
  storedAnalyses:analysis?{[data.topics[0].id]:analysis}:{},topics:data.topics
 }));
}
function insight(markup:string) {return markup.split('<aside class="right-panel">')[1];}
const legacy=()=>({...report('2026-11-30').topics[0].aiAnalysis!,model:'local-rules',
 summary:'这是规则模板摘要',detailedContent:'这是规则模板正文',outsiderContext:'这是规则模板背景',
 battle:{redLabel:'质疑',blueLabel:'围观',redScore:35,blueScore:65,redRationale:'规则红方',blueRationale:'规则蓝方'},
 platformAnalyses:[{sourceId:'weibo',sourceName:'微博',attitude:'这是规则模板观点',evidence:'规则证据',stance:'neutral' as const,confidence:52}]
});

test('hourly missing analysis is explicit and does not pretend an ongoing job or completed analysis',()=>{
 assert.match(hourly(),/标题分类 · 前 1 条，非评论情绪统计/);
 const html=insight(hourly());
 assert.match(html,/本期未预生成深入分析/);
 assert.equal((html.match(/本期未预生成深入分析/g)??[]).length,1);
 assert.match(html,/energy-pending-track/);
 assert.doesNotMatch(html,/SYNC|energy-duel|Platform Matrix/);
 assert.match(html,/来源链接/);
 assert.doesNotMatch(html,/尚未取得可展示的真实评论|用户评论|分析状态|尚未取得正文/);
});

test('legacy local rules cannot display invented prose or energy and confidence numbers',()=>{
 const analysis=legacy();
 for(const html of [insight(hourly(analysis)),insight(renderToStaticMarkup(createElement(DailyWorkbench,{report:{...report('2026-11-30'),topics:[{...report('2026-11-30').topics[0],aiAnalysis:analysis}]}})))]){
  assert.doesNotMatch(html,/规则模板|规则红方|规则蓝方|energy-duel|中性 · 52|中立 · 52/);
  assert.match(html,/深入分析暂不可用/);
 }
});

test('partial prose, source article and neutral real comment survive missing attitude analysis',()=>{
 const analysis:TopicAnalysis={...report('2026-11-30').topics[0].aiAnalysis!,analysisState:'partial',battleAvailable:false,
  summary:'救援队已转移十二名居民。',detailedContent:'当地通报称，救援队上午完成转移，现场仍在排查。',platformAnalyses:[],
  sourceArticles:[{sourceId:'thepaper',sourceName:'澎湃新闻',title:'转移工作最新通报',url:'https://www.thepaper.cn/newsDetail_forward_12345678',text:'经核实的报道正文保留了具体的时间和人数。'}],
  readerComments:[{id:'zhihu:123',sourceId:'zhihu',sourceName:'知乎',text:'希望继续公布后续安置情况。',url:'https://www.zhihu.com/question/123',articleUrl:'https://www.zhihu.com/question/123',rank:1,observedAt:'2026-11-30T08:00:00Z',side:'red'}]
 };
 const html=hourly(analysis);
 assert.match(html,/当地通报称，救援队上午完成转移/);
 assert.match(html,/经核实的报道正文/);
 assert.match(html,/href="https:\/\/www.thepaper.cn\/newsDetail_forward_12345678"/);
 assert.match(html,/希望继续公布后续安置情况/);
 assert.match(html,/comment-quote-neutral/);
 assert.ok(html.indexOf('当地通报称，救援队上午完成转移')<html.indexOf('comment-quotes'), 'reporting prose precedes comments');
 assert.ok(html.indexOf('comment-quotes')<html.indexOf('source-article-evidence'), 'comments precede the source appendix');
 assert.match(html,/<details class="[^"]*source-article-evidence[^"]*">/);
 assert.doesNotMatch(html,/<details[^>]*open/);
 assert.doesNotMatch(html,/energy-duel|尚未取得可展示的真实评论/);
 assert.ok(html.indexOf('救援队已转移十二名居民。')<html.indexOf('<aside'), 'list uses the actual saved summary');
});

test('daily metrics remain independent from unavailable debate analysis',()=>{
 const data=report('2026-11-30');delete data.topics[0].aiAnalysis;
 const html=insight(renderToStaticMarkup(createElement(DailyWorkbench,{report:data})));
 assert.doesNotMatch(html,/energy-duel|峰值爆发力|采样覆盖率/);
 assert.match(html,/energy-pending-track/);
 assert.match(html,/Daily Metrics/);assert.match(html,/峰值热度/);
});

test('legacy successful AI analyses keep their actual prose and validated battle and platform readings',()=>{
 const analysis=report('2026-11-30').topics[0].aiAnalysis!;
 const html=insight(hourly(analysis));
 assert.match(html,/完整分析/);assert.match(html,/energy-duel/);assert.match(html,/中立 · AI 置信度 80/);
 assert.match(html,/AI 观点解读，非民意统计/);
 assert.doesNotMatch(html,/深入分析暂不可用|尚未生成深入分析/);
});
test('a missing summary cannot hide the saved body in hourly or daily insights',()=>{
 const analysis:TopicAnalysis={...report('2026-11-30').topics[0].aiAnalysis!,summary:'',analysisState:'partial'};
 const data=report('2026-11-30');data.topics[0].aiAnalysis=analysis;
 for(const html of [insight(hourly(analysis)),insight(renderToStaticMarkup(createElement(DailyWorkbench,{report:data})))]) {
  assert.match(html,/完整分析/);
  assert.doesNotMatch(html,/深入分析暂不可用/);
 }
});
test('daily acquired reporting displays independently when no AI analysis exists',()=>{
 const data=report('2026-11-30');delete data.topics[0].aiAnalysis;
 data.topics[0].research={policy:'news-research-v1',checkedAt:data.generatedAt,status:'ready',questions:[],queries:[],warnings:[],documents:[
  {id:'event',title:'具体事件原文',url:'https://www.news.cn/article/current',publisher:'原文媒体',text:'已经核实的原文正文，不依赖 AI 解读。',retrievedAt:data.generatedAt,purpose:'event'},
  {id:'old',title:'背景资料',url:'https://www.news.cn/article/old',publisher:'原文媒体',text:'旧背景不能冒充当前事件正文。',retrievedAt:data.generatedAt,purpose:'background'}
 ]};
 const html=insight(renderToStaticMarkup(createElement(DailyWorkbench,{report:data})));
 assert.match(html,/已经核实的原文正文/);assert.match(html,/href="https:\/\/www.news.cn\/article\/current"/);
 assert.doesNotMatch(html,/旧背景不能冒充/);
});


test('valid AI comparison remains visible even when optional rationales are missing',()=>{
 const analysis=report('2026-11-30').topics[0].aiAnalysis!;
 analysis.battle={...analysis.battle,redRationale:'',blueRationale:''};
 const data=report('2026-11-30');data.topics[0].aiAnalysis=analysis;
 for(const html of [insight(hourly(analysis)),insight(renderToStaticMarkup(createElement(DailyWorkbench,{report:data})))]){
  assert.match(html,/energy-duel/);assert.match(html,/red-score">40/);assert.match(html,/blue-score">60/);
  assert.doesNotMatch(html,/energy-pending-track|duel-rationale|<p><\/p>/);
 }
});

test('unavailable comparisons retain a non-numeric module and no fabricated score or empty cards',()=>{
 const html=insight(hourly(legacy()));
 assert.match(html,/情绪能量/);assert.match(html,/energy-pending-track/);assert.match(html,/暂无可用分值/);
 assert.doesNotMatch(html,/energy-score|width:|35|65|50%|用户评论|分析状态/);
});

test('source descriptions remain visible without AI and title-only descriptions create no body placeholder',()=>{
 const text='当地今天上午通报，受影响路段已恢复通行，相关人员均已安全转移。';
 const html=insight(hourly(undefined,text));
 assert.match(html,/来源内容/);assert.ok(html.includes(text));
 const titleOnly=hourly(undefined,'测试话题');
 assert.doesNotMatch(insight(titleOnly),/来源内容/);
 assert.doesNotMatch(titleOnly,/尚未取得正文/);
});

test('source-only hourly and daily reports show a readable preview outside their closed full-text appendix',()=>{
 const prefix='通报确认，今天上午救援队已完成转移，十二名居民已得到安置。';
 const text=prefix+'报道补充了现场核查和后续安排。'.repeat(35)+'这是仅在展开全文后显示的末尾。';
 const article={sourceId:'thepaper',sourceName:'原文媒体',title:'救援安置工作通报',url:'https://www.thepaper.cn/newsDetail_forward_12345678',text};
 const analysis={...legacy(),sourceArticles:[article]};
 const data=report('2026-11-30');delete data.topics[0].aiAnalysis;
 data.topics[0].oneLine=data.topics[0].title;data.topics[0].whyItMatters=data.topics[0].title;
 data.topics[0].sourceArticles=[article];
 for(const html of [insight(hourly(analysis)),insight(renderToStaticMarkup(createElement(DailyWorkbench,{report:data})))]){
  const visible=html.split('<details class="source-article-evidence">')[0];
  assert.match(visible,/source-article-preview/);assert.ok(visible.includes(prefix));
  assert.match(visible,/原文媒体/);assert.ok(visible.includes('href="'+article.url+'"'));
  assert.doesNotMatch(visible,/这是仅在展开全文后显示的末尾/);
  assert.match(html,/<details class="source-article-evidence">/);assert.doesNotMatch(html,/<details[^>]*open/);
  assert.ok(html.includes(text),'full source text remains expandable');
 }
 assert.doesNotMatch(insight(hourly(analysis,'另一份已经取得的来源正文，说明了现场的具体安排。')),/source-article-preview/);
 const ready={...report('2026-11-30').topics[0].aiAnalysis!,sourceArticles:[article]};
 assert.doesNotMatch(insight(hourly(ready)),/source-article-preview/);
});
