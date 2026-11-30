import test from 'node:test';
import assert from 'node:assert/strict';
import {validateShareTranslation,getDailyShareCopy,getDailyShareTranslationState,type NumericalWarning} from '../src/lib/daily-share-copy';
import {report} from './helpers/data-fixtures';
const copy=(headline:string)=>({headline,overview:'',topics:[]});

test('numeric differences are advisory by default and return usable English',()=>{
 const warnings:NumericalWarning[]=[];
 const source=copy('中国近六成家庭户不超过两个人');
 const english=copy('Nearly 70% of Chinese households have no more than two people');
 assert.deepEqual(validateShareTranslation(english,source,{onNumericalWarning:warning=>warnings.push(warning)}),english);
 assert.equal(warnings.length,1);assert.equal(warnings[0].path,'headline');assert.equal(warnings[0].source,source.headline);
});
test('equivalent Chinese fractions and English percentages do not produce advisory noise',()=>{
 const warnings:NumericalWarning[]=[];
 const english=copy('Nearly 60% of Chinese households have no more than two people');
 assert.deepEqual(validateShareTranslation(english,copy('中国近六成家庭户不超过两个人'),{onNumericalWarning:w=>warnings.push(w)}),english);
 assert.deepEqual(warnings,[]);
});
test('advisory mode rejects identity changes while returning incomplete text with warnings',()=>{
 const source={headline:'标题',overview:'总览',topics:[{id:'t1',title:'标题',oneLine:'摘要',whyItMatters:'背景',sources:['微博']}]};
 const valid={headline:'Title',overview:'Overview',topics:[{id:'t1',title:'Title 60',oneLine:'Summary',whyItMatters:'Context',sources:['Weibo']}]};
 assert.throws(()=>validateShareTranslation({...valid,topics:[{...valid.topics[0],id:'t2'}]},source),/identity/);
 assert.equal(validateShareTranslation({...valid,overview:''},source).overview,'');
 assert.equal(validateShareTranslation({...valid,topics:[]},source).topics[0].title,'');
 assert.equal(validateShareTranslation({...valid,headline:'未翻译'},source).headline,'未翻译');
});
test('legacy saved English stays downloadable despite a numeric discrepancy',()=>{
 const saved=report('2026-11-15');saved.topics[0].title='中国近六成家庭户不超过两个人';
 saved.shareEnglish!.topics[0].title='Nearly 70% of Chinese households have no more than two people';
 assert.deepEqual(getDailyShareCopy(saved,'en'),saved.shareEnglish);
});
test('a numerical parser limitation also remains advisory',()=>{
 const warnings:NumericalWarning[]=[];
 const english=copy('One out of zero');
 assert.deepEqual(validateShareTranslation(english,copy('零分之一'),{onNumericalWarning:w=>warnings.push(w)}),english);
 assert.equal(warnings.length,1);
});

test('cached partial English stays readable and reports advisory fields without filling invented copy',()=>{
 const saved=report('2026-11-15');saved.shareEnglish!.overview='';
 const warnings:Array<{path:string;kind:string}>=[];
 const english=getDailyShareCopy(saved,'en',{onTranslationWarning:w=>warnings.push(w)});
 assert.equal(english.headline,saved.shareEnglish!.headline);
 assert.equal(english.overview,'');
 assert.ok(warnings.some(w=>w.path==='overview'&&w.kind==='missing'));
 assert.deepEqual(english.translationWarnings,warnings);
});

test('translation state normalizes legacy partial copy and never labels it ready without warning metadata',()=>{
 const state=getDailyShareTranslationState;
 const saved=report('2026-11-15');
 assert.equal(state({...saved,shareEnglish:undefined}),'missing');
 assert.equal(state(saved),'ready');
 const partial=structuredClone(saved);partial.shareEnglish!.overview='';
 assert.equal(partial.shareEnglish!.translationWarnings,undefined);
 assert.equal(state(partial),'partial');
 partial.shareEnglish!.topics[0].id='foreign';
 assert.equal(state(partial),'missing');
 const mixed=structuredClone(saved);mixed.shareEnglish!.headline='Daily 微博';
 assert.equal(state(mixed),'partial');
});
