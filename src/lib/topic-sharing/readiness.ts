import {topicReaderComments} from './readers';
import {visibleCommentQuotes} from '../comments/selection';
import type {TopicShareRecord} from './types';

/** Optional material notices never block use of the saved draft. */
export function topicShareReadiness(record:Pick<TopicShareRecord,'source'|'copy'>){
 const missing:string[]=[];
 if(record.copy.editorialPolicy==='news-commentary-v2'){
  const source=record.source;
  if(!source.photo?.dataBase64)missing.push('image');
  if(!topicReaderComments(source).length&&!visibleCommentQuotes(source.commentExamples??source.analysis?.commentExamples,source.analysis?.battle,'zh').length)missing.push('comments');
  if(!source.research?.documents.some(doc=>doc.purpose==='event'))missing.push('news');
 }
 return {ready:true,missing,message:missing.length?'未取得的补充素材：'+missing.map(item=>({image:'新闻图片',comments:'真实网友评论',news:'当前事件报道'})[item]).join('、')+'。可按已保存的实际内容发布或下载；缺失素材不会自动补写。':''};
}
