import test from 'node:test';
import assert from 'node:assert/strict';
import {extractResearchDocument,researchImages} from '../src/lib/topic-sharing/research/discovery';
import {researchTopicShare} from '../src/lib/topic-sharing/research';
import type {TopicShareSource} from '../src/lib/topic-sharing/types';

const url='https://news.mydrivers.com/1/1169/1169914.htm';
const title='于东来与余承东同桌聚餐';
const photo='https://img1.mydrivers.com/img/20261201/dinner.png';
const source:TopicShareSource={ref:{kind:'daily',date:'2026-12-01',topicId:'dinner'},sourceKey:'a'.repeat(64),fingerprint:'b'.repeat(64),date:'2026-12-01',observedAt:'2026-12-01T09:00:00Z',topicId:'dinner',title:'于东来余承东聚餐',summary:'',detail:'',context:'',categories:['news'],rank:1,signal:'new',links:[]};
const head=`<title>${title}</title><meta property="article:published_time" content="2026-12-01T12:58:00+08:00"><meta property="og:image" content="${photo}">`;

test('JavaScript comparisons and markup strings cannot swallow the following article',()=>{
 const html=head+'<script>if (year < 2016) hide(); const markup="<script>"; const fake="<article>脚本内容</article>";</script><style>.x::before {content:"<nav>"}</style><article>'+('于东来与余承东同桌聚餐，现场照片显示两人同框。').repeat(14)+'</article>';
 const doc=extractResearchDocument(url,html,'2026-12-01T10:00:00Z','event',{editionDate:'2026-12-01'});
 assert.match(doc.text,/现场照片显示两人同框/);assert.doesNotMatch(doc.text,/脚本内容|if \(year|content:/);
 assert.equal(doc.purpose,'event');
});

test('article and lazy images are discovered without mistaking banners and related stories for event photos',()=>{
 const html=`<title>${title}</title><header><img src="/banner.jpg" width="1080" height="300"></header><div class="news_info"><div><img src="data:image/gif;base64,placeholder" data-original="${photo}" w="600" h="800"></div><picture><source srcset="/small.jpg 400w, /full.jpg 1200w"><img src="/fallback.jpg"></picture></div><img src="/other-event.jpg" alt="另一位演员出席活动"><aside><img src="/aside.jpg"></aside><footer><img src="/logo.png"></footer>`;
 const images=researchImages(html,url,'快科技');
 assert.ok(images.some(image=>image.url===photo));assert.ok(images.some(image=>image.url==='https://news.mydrivers.com/full.jpg'));
 assert.ok(images.every(image=>image.pageUrl===url&&image.publisher==='快科技'));
 assert.ok(images.every(image=>!/(?:banner|other-event|logo|placeholder)/.test(image.url)));
});

test('a matching event page can supply its photo even when a short body is unavailable',async()=>{
 const warnings:string[]=[];
 const result=await researchTopicShare(source,{now:()=>Date.parse('2026-12-01T10:00:00Z'),log:(level,message)=>{if(level==='warn')warnings.push(message);},plan:async()=>({questions:[],queries:[{query:source.title,purpose:'event',language:'zh'}]}),search:async()=>[{url,title,snippet:'于东来与余承东同桌聚餐的现场合影',publishedAt:'2026-12-01T04:58:00Z'}],read:async page=>({url:page,contentType:'text/html',text:head+'<article>于东来与余承东聚餐，同框照片由现场网友发布。</article>'})});
 assert.equal(result.research?.documents.length,0,'a short caption is not promoted to a full report');
 assert.equal(result.research?.imageCandidates?.[0]?.url,photo);
 assert.ok(warnings.some(message=>message.includes('未读取正文')&&message.includes('mydrivers.com')),'failed-body reasons appear in task logs');
});

test('an explicitly old page does not supply a photograph for the current event',async()=>{
 const html=head.replace('2026-12-01T12:58:00+08:00','2020-12-01T12:58:00+08:00')+'<article>'+('于东来与余承东同桌聚餐的旧报道。').repeat(20)+'</article>';
 const result=await researchTopicShare(source,{now:()=>Date.parse('2026-12-01T10:00:00Z'),plan:async()=>({questions:[],queries:[{query:source.title,purpose:'event',language:'zh'}]}),search:async()=>[{url,title,snippet:'同桌聚餐',publishedAt:'2026-12-01T04:58:00Z'}],read:async page=>({url:page,contentType:'text/html',text:html})});
 assert.equal(result.research?.imageCandidates?.length,0);
 assert.equal(result.research?.documents[0].purpose,'background');
});

test('an explicit article image wins over unrelated recommendations elsewhere in main',()=>{
 const html=`<title>${title}</title><main><section class="recommended"><img src="/other-event.jpg" alt="另一位演员出席活动" width="800" height="600"></section><article><p>${title}</p><img src="/event.jpg" width="800" height="600"><div class="related"><img src="/related.jpg" width="800" height="600"></div></article></main>`;
 assert.deepEqual(researchImages(html,url,'快科技').map(image=>image.url),['https://news.mydrivers.com/event.jpg']);
});

test('a short metadata div cannot hide the complete article elsewhere on the page',()=>{
 const text='于东来与余承东同桌聚餐，现场照片显示两人同框。'.repeat(14);
 const html=head+'<div class="news_info">日期作者</div><div id="content">'+text+'</div>';
 assert.ok(extractResearchDocument(url,html,'2026-12-01T10:00:00Z').text.includes(text));
});
