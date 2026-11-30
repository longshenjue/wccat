import {
  readRecentTopicAnalysisBeforeDate,
  readTopicAnalysesForDate,
  saveAiAnalysisLogToDb,
  saveTopicAnalysisToDb,
  writeGeneration,
  getDb
} from "./db";
import type {ArticleContext} from './fulltext';
import { analyzeTopicWithDeepSeek, buildFallbackTopicAnalysis, type TopicAnalysis } from "./topic-analysis";
import type { DailySnapshot } from "./types";
import {MaintenanceError,guardedWrite} from "./maintenance";
import {precomputeCommentExamples} from './comments/runtime';
import {analysisHasBattle,analysisHasProse,TOPIC_ANALYSIS_POLICY_VERSION} from './analysis-state';
import {prepareHourlyTopicReporting} from './hourly-reporting';

const defaultLimit = 1;

export async function precomputeTopicAnalyses(snapshot: DailySnapshot, top?: number,options:{prepareReporting?:typeof prepareHourlyTopicReporting;force?:boolean}={}) {
  const generation = writeGeneration();
  const configuredLimit = Number(process.env.WCCAT_ANALYZE_TOPICS ?? defaultLimit);
  const limit = Number.isFinite(top) && top ? top : configuredLimit;
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : defaultLimit;
  const existing = readTopicAnalysesForDate(snapshot.date);
  const canUpgradeLocalFallbacks = Boolean(process.env.DEEPSEEK_API_KEY);
  const candidates = snapshot.topics.slice(0, safeLimit);
  const topics = candidates.filter((topic) => {
    const analysis = existing[topic.id];
    if (!analysis) {
      return true;
    }

    return canUpgradeLocalFallbacks && (options.force || !analysisHasProse(analysis) ||
      (/deepseek/i.test(analysis.model) && analysis.analysisPolicyVersion !== TOPIC_ANALYSIS_POLICY_VERSION && analysis.analysisRefreshAttemptedVersion !== TOPIC_ANALYSIS_POLICY_VERSION));
  });

  const skipped = candidates.length - topics.length;
  const commentLinks:Record<string,Array<{sourceId:string;url:string}>>={};
  console.log(
    `[WcCAT][AI] precompute top ${safeLimit}: ${topics.length} pending, ${skipped} skipped${
      canUpgradeLocalFallbacks ? ", local fallback upgrade enabled" : ""
    }`
  );

  for (const topic of topics) {
    let attemptId:string|undefined;
    const existingAnalysis = existing[topic.id];
    let articleContexts:ArticleContext[]=existingAnalysis?.sourceArticles??[];
    const persist=(analysis:TopicAnalysis)=>guardedWrite(getDb(),()=>{
      if(JSON.stringify(readTopicAnalysesForDate(snapshot.date)[topic.id])!==JSON.stringify(existingAnalysis)){
        console.log(`[WcCAT][AI] #${topic.rank} a newer analysis was saved; keeping it`);return false;
      }
      const retained = analysis.model === 'local-rules' && analysisHasProse(existingAnalysis) ? {...existingAnalysis,analysisRefreshAttemptedVersion:TOPIC_ANALYSIS_POLICY_VERSION} : analysis;
      const comparison = !analysisHasBattle(retained) && analysisHasBattle(existingAnalysis)
        ? {battle:existingAnalysis!.battle,battleAvailable:true} : {};
      saveTopicAnalysisToDb(snapshot.date,topic.id,{...retained,...comparison,sourceArticles:articleContexts,
        commentExamples:analysis.commentExamples??existingAnalysis?.commentExamples,
        readerComments:analysis.readerComments??existingAnalysis?.readerComments},generation,snapshot.evidenceRunIds,{topic,attemptId});
      return true;
    },generation);
    if (existingAnalysis?.model === "local-rules") {
      console.log(`[WcCAT][AI] upgrading #${topic.rank} ${topic.title} from local-rules`);
    }

    try {
      const reporting=await (options.prepareReporting??prepareHourlyTopicReporting)(topic,snapshot,{
        commentsEnabled:process.env.WCCAT_COMMENTS_ENABLED!=='false'&&process.env.WCCAT_COMMENTS_ENABLED!=='0'&&Number(process.env.WCCAT_COMMENT_TOPICS??10)!==0,
        log:(level,message)=>console[level](`[WcCAT][reporting] #${topic.rank} ${message}`)
      });
      const freshUrls=new Set(reporting.articleContexts.map(row=>row.url));
      articleContexts=[...reporting.articleContexts,...articleContexts.filter(row=>!freshUrls.has(row.url))].slice(0,4);
      commentLinks[topic.id]=reporting.commentLinks;
      const previous = readRecentTopicAnalysisBeforeDate(snapshot.date, topic.id);
      const previousAnalysis = previous?.analysis.model === "local-rules" ? undefined : previous?.analysis;
      if (previous && previousAnalysis) {
        console.log(`[WcCAT][AI] anchoring #${topic.rank} to ${previous.snapshotDate}`);
      }
      const analysis = await analyzeTopicWithDeepSeek(topic, articleContexts, previousAnalysis, (trace) => {
        attemptId=saveAiAnalysisLogToDb(snapshot.date, topic.id, trace, generation);
        console.log(
          `[WcCAT][AI] #${topic.rank} ${trace.provider}/${trace.model} ${trace.status} ${trace.durationMs}ms fallback=${trace.usedFallback}`
        );
        if (trace.error) {
          console.warn(`[WcCAT][AI] #${topic.rank} ${trace.error}`);
        }
      });
      if(!persist(analysis))continue;
      if (analysis.model === "local-rules" && analysisHasProse(existingAnalysis)) {
        console.warn(`[WcCAT] AI refresh unavailable for #${topic.rank}; preserved saved analysis and acquired articles. Retry explicitly with npm run analyze -- top=${safeLimit} --force.`);
      } else if (analysis.model === "local-rules") {
        console.warn(`[WcCAT] AI analysis unavailable for #${topic.rank} ${topic.title}; saved local-rules fallback. Retry with npm run analyze -- top=${safeLimit}`);
      } else {
        console.log(`[WcCAT] analyzed #${topic.rank} ${topic.title} via ${analysis.model}`);
      }
    } catch (error) {
      if (error instanceof MaintenanceError) throw error;
      if(!persist(buildFallbackTopicAnalysis(topic)))continue;
      console.warn(`[WcCAT] analysis fallback for ${topic.title}`, error);
    }
  }
  await precomputeCommentExamples(snapshot,commentLinks);
}
