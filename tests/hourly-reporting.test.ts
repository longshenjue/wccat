import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshot} from './helpers/data-fixtures';
import {prepareHourlyTopicReporting,discoverHourlyTopicDiscussions} from '../src/lib/hourly-reporting';
import type {TopicShareSource} from '../src/lib/topic-sharing/types';
import {researchTopicShare} from '../src/lib/topic-sharing/research';

test('search-only hourly items retain verified current article bodies and discussion entrances',async()=>{
 const snap=snapshot('2026-11-30-16','2026-11-30T08:00:00Z'),topic=snap.topics[0];
 topic.occurrences[0].url='https://www.baidu.com/s?wd=topic';topic.occurrences[0].contentType='topic';
 let researched=0,discovered=0;
 const result=await prepareHourlyTopicReporting(topic,snap,{now:()=>Date.parse('2026-11-30T08:01:00Z'),research:async source=>{
  researched++;assert.equal(source.date,'2026-11-30');assert.equal(source.links[0].url,topic.occurrences[0].url);
  return {...source,research:{policy:'news-research-v1',checkedAt:snap.generatedAt,status:'ready',questions:[],queries:[],warnings:[],threadCandidates:[{sourceId:'qq-news',sourceName:'腾讯新闻',title:'原帖',url:'https://new.qq.com/rain/a/20261130A04GH900'}],documents:[
   {id:'event',title:'事件正文',text:'已核实的事件报道正文',url:'https://news.example/story',publisher:'报道媒体',retrievedAt:snap.generatedAt,purpose:'event'},
   {id:'background',title:'旧事',text:'不能充当当前正文',url:'https://news.example/old',publisher:'报道媒体',retrievedAt:snap.generatedAt,purpose:'background'}]}};
 },discover:async()=>{discovered++;return [{sourceId:'qq-news',url:'https://new.qq.com/rain/a/20261130A04GH900'}];}});
 assert.equal(researched,1);assert.equal(discovered,0,'alternate discussion search waits until the original collector has no comments');assert.deepEqual(result.articleContexts.map(row=>row.text),['已核实的事件报道正文']);
 assert.deepEqual(result.commentLinks,[{sourceId:'qq-news',url:'https://new.qq.com/rain/a/20261130A04GH900'}]);
 assert.equal(topic.occurrences.length,1);
});

test('historical snapshots do not attach newly retrieved articles or discussions',async()=>{
 const snap=snapshot('2026-11-25-16','2026-11-25T08:00:00Z');
 const result=await prepareHourlyTopicReporting(snap.topics[0],snap,{now:()=>Date.parse('2026-11-30T08:01:00Z'),research:async()=>{throw Error('must not retrieve');},discover:async()=>{throw Error('must not discover');}});
 assert.deepEqual(result,{articleContexts:[],commentLinks:[]});
});

test('historical discussion discovery never searches current threads',async()=>{
 const snap=snapshot('2026-11-30-16','2026-11-30T08:00:00Z');
 const now=()=>Date.parse('2026-11-30T08:01:00Z');
 const result=await discoverHourlyTopicDiscussions(snap.topics[0],{...snap,generatedAt:'2026-11-25T08:00:00Z'},{now,discover:async()=>{throw Error('must not discover');}});
 assert.deepEqual(result,[]);
});

test('an actual article in third occurrence is read ahead of search-only ranking links',async()=>{
 const snap=snapshot('2026-11-30-16','2026-11-30T08:00:00Z'),topic=snap.topics[0];topic.title='航天员返回地球';
 const first={...topic.occurrences[0],url:'https://www.baidu.com/s?wd=return',contentType:'topic' as const};
 topic.occurrences=[first,{...first,sourceId:'toutiao',url:'https://www.toutiao.com/search/?keyword=return'},
  {...first,sourceId:'news',sourceName:'原文媒体',contentType:'article',url:'https://www.news.cn/article/current'}];
 const read:string[]=[];
 const result=await prepareHourlyTopicReporting(topic,snap,{now:()=>Date.parse('2026-11-30T08:01:00Z'),commentsEnabled:false,
  research:(source:TopicShareSource)=>researchTopicShare(source,{
   now:()=>Date.parse('2026-11-30T08:01:00Z'),plan:async()=>({questions:[],queries:[{query:topic.title,purpose:'event'}]}),search:async()=>[],
   read:async url=>{read.push(url);return {url,contentType:'text/html',text:'<head><title>航天员返回地球</title><meta property="article:published_time" content="2026-11-30T07:00:00Z"></head><article>'+('航天员返回地球，返回舱已在预定区域着陆。').repeat(20)+'</article>'};}
  })
 });
 assert.deepEqual(read,['https://www.news.cn/article/current']);assert.equal(result.articleContexts.length,1);
});

test('real research extraction reads current bodies behind a search hotlist without using its snippet as prose',async()=>{
 const snap=snapshot('2026-11-30-16','2026-11-30T08:00:00Z'),topic=snap.topics[0];
 topic.title='航天员返回地球';topic.occurrences[0].url='https://www.baidu.com/s?wd=return';topic.occurrences[0].contentType='topic';
 let searches=0,reads=0;
 const result=await prepareHourlyTopicReporting(topic,snap,{now:()=>Date.parse('2026-11-30T08:01:00Z'),commentsEnabled:false,
  research:source=>researchTopicShare(source,{
   now:()=>Date.parse('2026-11-30T08:01:00Z'),plan:async()=>({questions:[],queries:[{query:topic.title,purpose:'event'}]}),
   search:async()=>{searches++;return [{title:'航天员返回地球，任务圆满完成',url:'https://www.news.cn/article/astronauts',snippet:'检索摘要不能代替报道',publishedAt:'2026-11-30T07:00:00Z'}];},
   read:async url=>{reads++;return {url,contentType:'text/html',text:'<html><head><title>航天员返回地球，任务圆满完成</title><meta property="article:published_time" content="2026-11-30T07:00:00Z"><meta property="og:site_name" content="报道原站"></head><body><nav>站点导航</nav><article>'+('航天员返回地球，任务圆满完成。返回舱在预定区域着陆，现场人员开展检查。').repeat(12)+'</article></body></html>'};}
  })
 });
 assert.ok(searches<=3);assert.equal(reads,1);assert.equal(result.articleContexts.length,1);assert.match(result.articleContexts[0].text,/返回舱在预定区域着陆/);
 assert.doesNotMatch(result.articleContexts[0].text,/检索摘要|站点导航/);assert.equal(result.articleContexts[0].sourceName,'报道原站');
});

test('research-provided verified original threads avoid an additional discussion search',async()=>{
 const snap=snapshot('2026-11-30-16','2026-11-30T08:00:00Z');
 const result=await prepareHourlyTopicReporting(snap.topics[0],snap,{now:()=>Date.parse('2026-11-30T08:01:00Z'),
  research:async source=>({...source,research:{policy:'news-research-v1',checkedAt:snap.generatedAt,status:'partial',questions:[],queries:[],documents:[],warnings:[],threadCandidates:[{sourceId:'qq-news',sourceName:'腾讯新闻',title:'原帖',url:'https://new.qq.com/rain/a/20261130A04GH900'}]}}),
  discover:async()=>{throw Error('must not discover');}
 });
 assert.deepEqual(result.commentLinks,[{sourceId:'qq-news',url:'https://new.qq.com/rain/a/20261130A04GH900'}]);
});
