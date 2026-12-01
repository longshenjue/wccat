import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './helpers/data-fixtures';
import {EvidenceStore} from '../src/lib/evidence-store';

// A URL was captured before its ID; a second URL later claimed the same ID.
// Seeing both together must not abort the entire hourly snapshot or rewrite history.
test('an existing URL/ID alias conflict cannot abort snapshot collection or discard other articles',async()=>{
 const ctx=await testDatabase(),db=ctx.getDb(),store=new EvidenceStore(db),previousFetch=globalThis.fetch;
 const savedEnv={DEEPSEEK_API_KEY:process.env.DEEPSEEK_API_KEY,TIANAPI_ENABLED:process.env.TIANAPI_ENABLED,WCCAT_IMAGE_ENRICHMENT:process.env.WCCAT_IMAGE_ENRICHMENT};
 delete process.env.DEEPSEEK_API_KEY;process.env.TIANAPI_ENABLED='false';process.env.WCCAT_IMAGE_ENRICHMENT='off';
 try{
  const source={provider:'direct',platform:'thepaper',adapter:'wccat-ingest-v1',capability:'hotlist' as const};
  const url='https://www.thepaper.cn/newsDetail_forward_12345678';
  const first=store.recordBatch({id:'old-url',source,status:'success',items:[{url,title:'早期报道'}]});
  const second=store.recordBatch({id:'old-id',source,status:'success',items:[{url:'https://m.thepaper.cn/newsDetail_forward_12345678',platformId:'12345678',title:'另一入口'}]});
  const before=db.prepare('select * from document_aliases order by alias').all();
  globalThis.fetch=async input=>String(input).includes('cache.thepaper.cn')
   ?Response.json({data:{hotNews:[{contId:'12345678',title:'存在历史别名冲突的新闻'},{contId:'12345679',title:'本轮正常新闻'}]}})
   :Response.json({data:[]});
  const {createDailySnapshot,saveSnapshot}=await import('../src/lib/store');
  const value=await createDailySnapshot('2026-12-01-16');await saveSnapshot(value);
  assert.deepEqual(value.rawItems.map(item=>item.title),['存在历史别名冲突的新闻','本轮正常新闻']);
  assert.ok(ctx.readSnapshotFromDb(value.date));
  const run=db.prepare("select id,status,error,response_hash,item_count from collection_runs where legacy_snapshot_date=? and source_id=(select id from library_sources where platform='thepaper' and provider='direct' and adapter='wccat-ingest-v1')").get(value.date) as {id:string;status:string;error:string;response_hash:string;item_count:number};
  assert.equal(run.status,'partial');assert.equal(run.item_count,2);
  assert.match(run.error,/12345678/);assert.match(run.error,/thepaper/);
  assert.match(JSON.stringify(store.readBlob(run.response_hash)),/存在历史别名冲突的新闻/);
  const observations=db.prepare('select o.document_id,r.title from document_observations o join document_revisions r on r.id=o.revision_id where o.run_id=?').all(run.id);
  assert.equal(observations.length,1);assert.equal((observations[0] as {title:string}).title,'本轮正常新闻');
  assert.notEqual(first.documentIds[0],second.documentIds[0]);
  for(const alias of before)assert.ok(db.prepare('select 1 from document_aliases where platform=@platform and alias=@alias and document_id=@document_id').get(alias as Record<string,string>));
  assert.equal(store.readDocument(first.documentIds[0])?.observations.length,1);
  assert.equal(store.readDocument(second.documentIds[0])?.observations.length,1);
 }finally{
  globalThis.fetch=previousFetch;
  for(const [key,value] of Object.entries(savedEnv))if(value===undefined)delete process.env[key];else process.env[key]=value;
  ctx.close();
 }
});
