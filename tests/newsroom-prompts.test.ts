import test from 'node:test';
import assert from 'node:assert/strict';

test('news tasks share one short reporting policy without teaching public evidence-gap filler',async()=>{
 const prompts=await import('../src/lib/newsroom/prompts').catch(error=>assert.fail(`Shared newsroom prompts are missing: ${error.message}`));
 for(const task of ['topic','daily','shareen','analysis','research'] as const){
  const prompt=prompts.newsroomPrompt(task);
  assert.equal(prompt.split('SOURCE POLICY').length-1,1);
  assert.match(prompt,/publication date.*event date/i);assert.match(prompt,/current.*background/i);
  assert.doesNotMatch(prompt,/可以使用[“"]从榜单信号看|明确说[“"]从现有榜单信号看|otherwise give a cautious AI editorial estimate/i);
  assert.ok(prompt.length<6500,`${task} must remain a focused contract`);
 }
 assert.match(prompts.newsroomPrompt('topic'),/image.*comments/i);
 assert.match(prompts.newsroomPrompt('shareen'),/every.*original.*title/i);
});

test('generated prose remains intact when editorial diagnostics flag an evidence limitation',async()=>{
 const {cleanGeneratedNewsText,cleanGeneratedNewsValue,hasNewsroomDiagnostics}=await import('../src/lib/newsroom/prose');
 for(const text of ['现有证据不足以支持对当事人的指控。','A股“史诗级暴涨”上热搜，但缺具体数据佐证。','11月27日，沪指午后拉升。现有材料没有给出涨幅。监管部门宣布完善稳市机制。','Saved material does not provide a date. The regulator announced a new measure.']) {
  assert.equal(hasNewsroomDiagnostics(text),true);
  assert.equal(cleanGeneratedNewsText(text),text);
  const copy={summary:text,article:{body:text},replies:[text]};
  assert.deepEqual(cleanGeneratedNewsValue(copy),copy);
 }
});
