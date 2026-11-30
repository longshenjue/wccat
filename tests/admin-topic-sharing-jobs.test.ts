import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {EventEmitter} from 'node:events';
import {report,testDatabase} from './helpers/data-fixtures';

test('known selected columns enqueue before optional evidence acquisition while unknown columns remain rejected',async t=>{
 const ctx=await testDatabase();
 const stub=t.mock.method(childProcess,'spawn',()=>Object.assign(new EventEmitter(),{unref(){}}));
 syncBuiltinESMExports();
 try{
  const {createJob}=await import('../src/lib/admin-jobs');
  const {loadTopicShareSource}=await import('../src/lib/topic-sharing/service');
  ctx.saveDailyReportToDb(report('2026-11-28'));
  const source=loadTopicShareSource({kind:'daily',date:'2026-11-28',topicId:'topic-one'});
  assert.throws(()=>createJob({kind:'topic-sharing',topicRef:source.ref,column:'unknown' as 'voices'}));
  const job=createJob({kind:'topic-sharing',topicRef:source.ref,column:'voices',expectedRevision:'none',expectedSourceFingerprint:source.fingerprint});
  assert.equal(job.status,'queued');assert.equal(job.input.column,'voices');
  assert.equal(job.input.expectedSourceFingerprint,source.fingerprint);
  assert.equal(job.input.expectedRevision,'none');
 }finally{stub.mock.restore();syncBuiltinESMExports();ctx.close();}
});
