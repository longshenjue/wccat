import test from 'node:test';
import assert from 'node:assert/strict';
import {translateDailyShare} from '../src/lib/daily-share-translation';
import {report} from './helpers/data-fixtures';

test('translation retries structural failures but accepts advisory numerical differences',async(t)=>{
 const previousFetch=globalThis.fetch,previousKey=process.env.DEEPSEEK_API_KEY;
 process.env.DEEPSEEK_API_KEY='test-only-key';
 const source=report('2026-11-13');
 source.topics[0].aiAnalysis!.detailedContent='2027年考试安排在2026年12月19日至20日。';
 const valid=structuredClone(source.shareEnglish!);
 valid.analysis!.detailedContent='The 2027 exam is on December 19–20, 2026.';
 const invalid={...valid,overview:''};
 source.shareEnglish=undefined;
 try{
  await t.test('uses validation feedback to repair missing English copy',async()=>{
   let calls=0;const requests:Record<string,unknown>[]=[];
   globalThis.fetch=async(_url,options)=>{calls++;requests.push(JSON.parse(String(options?.body)));return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(calls===1?invalid:valid)}}]});};
   assert.deepEqual(await translateDailyShare(source),valid);
   assert.equal(calls,2);
   assert.match(JSON.stringify(requests[1]),/overview/);
   const repairMessages=requests[1].messages as Array<{role:string;content:string}>;
   assert.ok(!repairMessages.some(message=>message.role==='user'&&message.content.includes(valid.analysis!.detailedContent)),'accepted English is not sent for retranslation');
   const repairSource=repairMessages.at(-1)!.content;
   assert.ok(!repairSource.includes(source.topics[0].title),'repair request excludes complete source fields');
  });
  await t.test('does not retry HTTP authentication failures',async()=>{
   let calls=0;globalThis.fetch=async()=>{calls++;return new Response('',{status:401});};
   assert.equal(await translateDailyShare(source),undefined);assert.equal(calls,1);
  });
  await t.test('retains partial copy after two incomplete outputs',async()=>{
   let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify(invalid)}}]});};
   const result=await translateDailyShare(source);assert.equal(result?.headline,valid.headline);assert.equal(result?.overview,'');assert.ok(result?.translationWarnings?.some(w=>w.path==='overview'));assert.equal(calls,2);
  });
  await t.test('retains translated fragments when corrective HTTP or network calls fail',async()=>{
   for(const failure of ['http','network']){
    let calls=0;
    globalThis.fetch=async()=>{calls++;if(calls===1)return Response.json({choices:[{message:{content:JSON.stringify(invalid)}}]});if(failure==='network')throw new Error('offline');return new Response('',{status:503});};
    const result=await translateDailyShare(source);
    assert.equal(result?.headline,valid.headline);assert.equal(result?.overview,'');assert.equal(calls,2);
   }
  });
  await t.test('does not publish empty JSON or source badges alone when corrective transport fails',async()=>{
   const input=structuredClone(source);input.topics[0].aiAnalysis!.changeReason='首次分析';
   for(const value of [
    {},
    {topics:[{id:source.topics[0].id,sources:['Weibo']}]},
    {analysis:{changeReason:'First analysis',battle:{redLabel:'Concern',blueLabel:'Support'},platformAnalyses:[{sourceId:source.topics[0].aiAnalysis!.platformAnalyses[0].sourceId,sourceName:'Weibo',attitude:'Concerned'}]}}
   ]){
    let calls=0;
    globalThis.fetch=async()=>{calls++;return calls===1?Response.json({choices:[{message:{content:JSON.stringify(value)}}]}):new Response('',{status:503});};
    assert.equal(await translateDailyShare(input),undefined,'labels and metadata alone are not a usable English story');
    assert.equal(calls,2);
   }
  });
  await t.test('retains a detailed story alone when the other fields are missing and repair fails',async()=>{
   let calls=0;
   globalThis.fetch=async()=>{calls++;return calls===1?Response.json({choices:[{message:{content:JSON.stringify({analysis:{detailedContent:'The 2027 exam is on December 19–20, 2026.'}})}}]}):new Response('',{status:503});};
   const result=await translateDailyShare(source);
   assert.equal(result?.analysis?.detailedContent,'The 2027 exam is on December 19–20, 2026.');
   assert.equal(result?.headline,'');assert.equal(result?.analysis?.summary,'');assert.equal(calls,2);
  });
  await t.test('corrective output fills only missing fields without overwriting accepted prose',async()=>{
   let calls=0;const repair={...valid,headline:'Replacement must not win',analysis:undefined};
   globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify(calls===1?invalid:repair)}}]});};
   const result=await translateDailyShare(source);
   assert.equal(result?.headline,valid.headline);assert.equal(result?.analysis!.detailedContent,valid.analysis!.detailedContent);assert.equal(result?.overview,valid.overview);assert.equal(calls,2);
  });
  await t.test('preserves Han terms as advisory without retrying',async()=>{
   let calls=0;const mixed={...valid,headline:'Daily 微博'};
   globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify(mixed)}}]});};
   const result=await translateDailyShare(source);assert.equal(result?.headline,'Daily 微博');assert.equal(calls,1);assert.deepEqual(result?.translationWarnings,[{path:'headline',kind:'untranslated'}]);
  });
  await t.test('rejects malicious identity changes without attaching foreign text to ranked topics',async()=>{
   let calls=0;const foreign={...valid,topics:[{...valid.topics[0],id:'foreign-id'}]};
   globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify(foreign)}}]});};
   assert.equal(await translateDailyShare(source),undefined);assert.equal(calls,2);
  });
  await t.test('explicit regeneration repairs a cached partial without retranslating good saved fields',async()=>{
   const saved=structuredClone(source);saved.shareEnglish={...valid,overview:''};
   let calls=0;const requests:Array<{messages:Array<{content:string}>}>=[];
   globalThis.fetch=async(_url,options)=>{calls++;requests.push(JSON.parse(String(options?.body)));return Response.json({choices:[{message:{content:JSON.stringify({fields:[{path:'overview',text:'Repaired overview'}]})}}]});};
   const result=await translateDailyShare(saved);
   assert.equal(result?.overview,'Repaired overview');assert.equal(result?.headline,valid.headline);assert.equal(calls,1);
   assert.ok(!JSON.stringify(requests).includes(saved.topics[0].title));
  });
  await t.test('valid first output needs only one API request',async()=>{
   let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify(valid)}}]});};
   assert.deepEqual(await translateDailyShare(source),valid);assert.equal(calls,1);
  });
  await t.test('date differences stay available and emit an accepted info message without retry',async()=>{
   const english=structuredClone(valid);english.analysis!.detailedContent='In 2026 the 2027 exam is on December 19–20.';
   let calls=0;const logs:Array<{level:string;message:string}>=[];
   globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify(english)}}]});};
   assert.deepEqual(await translateDailyShare(source,(level,message)=>logs.push({level,message})),english);
   assert.equal(calls,1);assert.equal(logs.length,1);assert.equal(logs[0].level,'info');
   assert.match(logs[0].message,/已接受，不重试/);assert.match(logs[0].message,/analysis\.detailedContent/);
  });
  await t.test('the real TOP8 title translates successfully without retry or numeric notices',async()=>{
   const input=structuredClone(source);input.topics[0].title='中国近六成家庭户不超过两个人';
   const english=structuredClone(valid);english.topics[0].title='Nearly 60% of Chinese households have no more than two people';
   let calls=0;const logs:string[]=[];
   globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify(english)}}]});};
   assert.deepEqual(await translateDailyShare(input,(_level,message)=>logs.push(message)),english);
   assert.equal(calls,1);assert.deepEqual(logs,[]);
  });
 }finally{globalThis.fetch=previousFetch;if(previousKey===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=previousKey;}
});
