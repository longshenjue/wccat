import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {report,testDatabase} from './helpers/data-fixtures';
import {topicShareCopy} from './helpers/topic-sharing-fixture';

test('saved news copy publishes and downloads with no optional photo, comments or current research',async()=>{
 const ctx=await testDatabase();
 try{
  const service=await import('../src/lib/topic-sharing/service');
  const {preparePublication,readPublication}=await import('../src/lib/publications/store');
  const {createTopicShareZip,topicShareTextFiles}=await import('../src/lib/topic-sharing/export');
  ctx.saveDailyReportToDb(report('2026-11-27'));
  const source=service.loadTopicShareSource({kind:'daily',date:'2026-11-27',topicId:'topic-one'}),copy=topicShareCopy(source);
  copy.editorialPolicy='news-commentary-v2';
  copy.en.article={title:'Saved English article',body:'The saved evidence supports this edited account.'};
  copy.zh.article={title:'已保存的中文文章',body:'已保存的证据支持这份编辑后的说明。'};
  const record=service.persistTopicShare(source,copy,'none');
  const reference=preparePublication({kind:'topic',id:record.id,expectedRevision:record.revision});
  const published=readPublication(reference.id)!;
  assert.equal(published.payload.cards[0].en.article?.body,copy.en.article.body);
  assert.equal(published.payload.cards[0].zh.article?.body,copy.zh.article.body);
  assert.equal(published.payload.cards[0].photo,undefined);
  assert.equal(published.payload.cards[0].comments.length,0);
  assert.throws(()=>preparePublication({kind:'topic',id:record.id,expectedRevision:'stale'}),/版本|更新/);
  const files=topicShareTextFiles(record,{reference,origin:'https://example.test'});
  assert.match(new TextDecoder().decode(files.find(file=>file.name==='article-en.md')!.data),/The saved evidence supports this edited account/);
  const png=new Uint8Array(await sharp({create:{width:20,height:20,channels:3,background:'#ffffff'}}).png().toBuffer());
  const zip=await createTopicShareZip(record,{en:png,zh:png},{reference,origin:'https://example.test'});
  assert.equal(new DataView(zip.buffer,zip.byteOffset,zip.byteLength).getUint32(0,true),0x04034b50);
  assert.ok(Buffer.from(zip).includes(Buffer.from('article-en.md')));
  assert.ok(Buffer.from(zip).includes(Buffer.from(copy.en.article.body)));
  assert.ok(Buffer.from(zip).includes(Buffer.from('en.png')));
  assert.throws(()=>topicShareTextFiles({...record,copy:{...record.copy,sourceFingerprint:'stale'}}),/来源版本/);
 }finally{ctx.close();}
});
