import test from 'node:test';
import assert from 'node:assert/strict';
import {report} from './helpers/data-fixtures';

test('public daily data exposes readable source articles without private queries or warnings',async()=>{
 const {publicDailyReport}=await import('../src/lib/newsroom/public-daily-report');
 const daily=report('2026-11-27');
 daily.topics[0].research={policy:'news-research-v1',checkedAt:'2026-11-27T09:00:00Z',status:'ready',queries:[],questions:['PRIVATE QUERY'],warnings:['PRIVATE FAILURE'],documents:[{id:'r-current',title:'Current report',url:'https://news.qq.com/rain/a/20261127A0BGAN00',publisher:'腾讯新闻',text:'已取得的当前事件原文。',retrievedAt:'2026-11-27T09:00:00Z',purpose:'event'}]};
 daily.topics[0].assetWarnings=['PRIVATE ASSET WARNING'];
 daily.topics[0].relatedDevelopments=[structuredClone(daily.topics[0])];
 const original=JSON.stringify(daily),result=publicDailyReport(daily),json=JSON.stringify(result);
 assert.doesNotMatch(json,/PRIVATE/);assert.equal(JSON.stringify(daily),original);assert.equal(result.topics[0].title,daily.topics[0].title);
 const {DailyWorkbench}=await import('../src/components/daily-workbench');
 const {createElement}=await import('react');const {renderToStaticMarkup}=await import('react-dom/server');
 const html=renderToStaticMarkup(createElement(DailyWorkbench,{report:result}));
 assert.match(html,/已取得的当前事件原文/);assert.match(html,/news.qq.com\/rain\/a\/20261127A0BGAN00/);
});

test('a related stage keeps its article body and citation through public projection and rendering',async()=>{
 const {publicDailyReport}=await import('../src/lib/newsroom/public-daily-report');
 const {DailyWorkbench}=await import('../src/components/daily-workbench');
 const {createElement}=await import('react');const {renderToStaticMarkup}=await import('react-dom/server');
 const daily=report('2026-11-30'),lead=daily.topics[0],stage=structuredClone(lead);
 delete lead.aiAnalysis;lead.oneLine=lead.title;lead.whyItMatters='';
 delete stage.aiAnalysis;stage.id='later';stage.title='独立的后续安置安排';
 stage.research={policy:'news-research-v1',checkedAt:daily.generatedAt,status:'ready',questions:['PRIVATE QUERY'],queries:[],warnings:[],documents:[{id:'r-stage',title:'安置通报',publisher:'媒体原文',url:'https://www.news.cn/article/shelter',text:'后续安置阶段已为十二名居民安排住所。',retrievedAt:daily.generatedAt,purpose:'event'}]};
 lead.relatedDevelopments=[stage];
 const result=publicDailyReport(daily),html=renderToStaticMarkup(createElement(DailyWorkbench,{report:result}));
 assert.match(html,/独立的后续安置安排/);assert.match(html,/后续安置阶段已为十二名居民安排住所/);
 assert.match(html,/href="https:\/\/www.news.cn\/article\/shelter"/);assert.doesNotMatch(JSON.stringify(result),/PRIVATE QUERY/);
});
