import type {ArticleContext} from '@/lib/fulltext';
import type {TopicAnalysis} from '@/lib/topic-analysis';
import type {TopicReaderComment} from '@/lib/topic-sharing/types';
import {topicReaderComments} from '@/lib/topic-sharing/readers';
import {visibleCommentQuotes} from '@/lib/comments/selection';
import {analysisHasBattle} from '@/lib/analysis-state';
import {CommentQuotes} from './comment-quotes';

type EvidenceProps={analysis?:TopicAnalysis;articles?:ArticleContext[]};
function sourceArticles({analysis,articles=[]}:EvidenceProps) {
 return [...new Map([...(analysis?.sourceArticles??[]),...articles].filter(article=>article.text.trim()&&/^https?:\/\//i.test(article.url)).map(article=>[article.url,article])).values()].slice(0,4);
}

/** A source-only report still needs readable content before its collapsed appendix. */
export function AnalysisSourcePreview(props:EvidenceProps) {
 const article=sourceArticles(props)[0];
 if(!article)return null;
 const characters=Array.from(article.text.replace(/\s+/g,' ').trim());
 const text=characters.slice(0,280).join('')+(characters.length>280?'…':'');
 return <section className="insight-block source-description source-article-preview">
  <span className="card-label">来源内容</span>
  <p>{text}</p>
  <a href={article.url} rel="noreferrer" target="_blank">{article.sourceName} · {article.title} ↗</a>
 </section>;
}

/** Reporting and observed comments remain useful when AI interpretation is unavailable. */
export function AnalysisEvidence(props:EvidenceProps) {
 const articles=sourceArticles(props);
 if(!articles.length)return null;
 return <details className="source-article-evidence">
  <summary>来源报道 · {articles.length} 篇原文</summary>
  {articles.map(article=><article key={article.url}>
   <a href={article.url} rel="noreferrer" target="_blank"><b>{article.title}</b> · {article.sourceName} ↗</a>
   <p>{article.text}</p>
  </article>)}
 </details>;
}

export function AnalysisComments({analysis,observations}:{analysis?:TopicAnalysis;observations?:TopicReaderComment[]}) {
 const battle=analysisHasBattle(analysis)?analysis!.battle:undefined;
 const sourceComments=observations?.length?observations:analysis?.readerComments;
 const observed=topicReaderComments({readerComments:sourceComments?.length?sourceComments:!battle?
  [analysis?.commentExamples?.red,analysis?.commentExamples?.blue].filter((quote):quote is NonNullable<typeof quote>=>Boolean(quote)):undefined})
  .map(quote=>battle?quote:{...quote,side:undefined});
 const classified=visibleCommentQuotes(analysis?.commentExamples,battle,'zh');
 if(!observed.length&&!classified.length)return null;
 return <CommentQuotes examples={analysis?.commentExamples} battle={battle} observations={observed}/>;
}
