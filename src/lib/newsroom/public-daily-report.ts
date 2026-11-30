import type {DailyReportTopic,WccatDailyReport} from '../daily-report';

function publicTopic(topic:DailyReportTopic):DailyReportTopic {
 const result={...topic};
 const articles=[...(topic.sourceArticles??[]),...(topic.research?.documents??[]).filter(doc=>doc.purpose==='event').map(doc=>({sourceId:'reporting',sourceName:doc.publisher,title:doc.title,url:doc.url,text:doc.text}))];
 if(articles.length)result.sourceArticles=[...new Map(articles.map(article=>[article.url,article])).values()];
 delete result.research;
 delete result.assetWarnings;
 if(result.relatedDevelopments)result.relatedDevelopments=result.relatedDevelopments.map(publicTopic);
 return result;
}

/** Readers receive article text and citations, while private retrieval diagnostics stay server-side. */
export function publicDailyReport(report:WccatDailyReport):WccatDailyReport {
 return {...report,shareEnglish:undefined,shareEn:undefined,topics:report.topics.map(publicTopic)};
}
