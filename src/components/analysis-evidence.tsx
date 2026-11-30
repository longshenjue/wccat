import type {ArticleContext} from '@/lib/fulltext';
import type {TopicAnalysis} from '@/lib/topic-analysis';
import type {TopicReaderComment} from '@/lib/topic-sharing/types';
import {topicReaderComments} from '@/lib/topic-sharing/readers';
import {visibleCommentQuotes} from '@/lib/comments/selection';
import {analysisHasBattle} from '@/lib/analysis-state';
import {CommentQuotes} from './comment-quotes';

/** Reporting and observed comments remain useful when AI interpretation is unavailable. */
export function AnalysisEvidence({analysis,articles:additionalArticles=[]}:{analysis?:TopicAnalysis;articles?:ArticleContext[]}) {
 const articles=[...new Map([...(analysis?.sourceArticles??[]),...additionalArticles].filter(article=>article.text.trim()&&/^https?:\/\//i.test(article.url)).map(article=>[article.url,article])).values()].slice(0,4);
 if(!articles.length)return null;
 return <section className="insight-block source-article-evidence">
  <span className="card-label">报道原文摘录</span>
  {articles.map(article=><article key={article.url}>
   <a href={article.url} rel="noreferrer" target="_blank"><b>{article.title}</b> · {article.sourceName} ↗</a>
   <p>{article.text}</p>
  </article>)}
 </section>;
}

export function AnalysisComments({analysis,observations}:{analysis?:TopicAnalysis;observations?:TopicReaderComment[]}) {
 const battle=analysisHasBattle(analysis)?analysis!.battle:undefined;
 const sourceComments=observations?.length?observations:analysis?.readerComments;
 const observed=topicReaderComments({readerComments:sourceComments?.length?sourceComments:!battle?
  [analysis?.commentExamples?.red,analysis?.commentExamples?.blue].filter((quote):quote is NonNullable<typeof quote>=>Boolean(quote)):undefined})
  .map(quote=>battle?quote:{...quote,side:undefined});
 const classified=visibleCommentQuotes(analysis?.commentExamples,battle,'zh');
 if(!observed.length&&!classified.length)return <section className="insight-block"><span className="card-label">用户评论</span><p>尚未取得可展示的真实评论。</p></section>;
 return <CommentQuotes examples={analysis?.commentExamples} battle={battle} observations={observed}/>;
}
