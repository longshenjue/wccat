import {numericalFacts,sameNumericalFacts} from './translation-facts';
import type { DailyReportTopic, WccatDailyReport } from './daily-report';
import type { TopicAnalysis } from './topic-analysis';

export type ShareLanguage = 'zh' | 'en';
export type ShareAnalysisCopy = Pick<TopicAnalysis, 'summary' | 'detailedContent' | 'outsiderContext' | 'changeReason'> & {
  battle: Pick<TopicAnalysis['battle'], 'redLabel' | 'blueLabel' | 'redRationale' | 'blueRationale'>;
  platformAnalyses: Array<Pick<TopicAnalysis['platformAnalyses'][number], 'sourceId' | 'sourceName' | 'attitude' | 'evidence'>>;
};
export type DailyShareCopy = {
  headline: string;
  overview: string;
  topics: Array<Pick<DailyReportTopic, 'id' | 'title' | 'oneLine' | 'whyItMatters' | 'sources'>>;
  analysis?: ShareAnalysisCopy;
  /** Advisory diagnostics: missing text stays empty; untranslated terms stay visible. */
  translationWarnings?: TranslationWarning[];
};

export function buildDailyShareCopy(report: WccatDailyReport): DailyShareCopy {
  const analysis = report.topics[0]?.aiAnalysis;
  return {
    headline: report.headline,
    overview: report.overview,
    topics: report.topics.slice(0, 10).map(({ id, title, oneLine, whyItMatters, sources }) => ({id, title, oneLine, whyItMatters, sources})),
    analysis: analysis ? {
      summary: analysis.summary,
      detailedContent: analysis.detailedContent,
      outsiderContext: analysis.outsiderContext,
      changeReason: analysis.changeReason,
      battle: {
        redLabel: analysis.battle.redLabel,
        blueLabel: analysis.battle.blueLabel,
        redRationale: analysis.battle.redRationale,
        blueRationale: analysis.battle.blueRationale
      },
      platformAnalyses: analysis.platformAnalyses.map(({sourceId, sourceName, attitude, evidence}) => ({sourceId, sourceName, attitude, evidence}))
    } : undefined
  };
}

export type TranslationWarning = {path:string;kind:'missing'|'untranslated'};

export function isDailyShareTranslationComplete(copy:DailyShareCopy):boolean {
  return !copy.translationWarnings?.length;
}

export type NumericalWarning = {path:string;source:string;translated:string};
export type TranslationValidationOptions = {
  /** Production favors a usable translation; strict comparison remains available for diagnostics. */
  numerical?:'warn'|'strict';
  onNumericalWarning?:(warning:NumericalWarning)=>void;
  onTranslationWarning?:(warning:TranslationWarning)=>void;
};

export function validateShareTranslation(value: unknown, original: DailyShareCopy, options:TranslationValidationOptions = {}): DailyShareCopy {
  const warnings:NumericalWarning[]=[];
  const translationWarnings:TranslationWarning[]=[];
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Missing translation object');
  function validate(candidate: unknown, source: unknown, key = '', path = '', absent = false): unknown {
    if (typeof source === 'string') {
      if (key === 'id' || key === 'sourceId') {
        if (!absent && candidate !== source) throw new Error(`Changed identity: ${path}`);
        return source;
      }
      const text = typeof candidate === 'string' ? candidate.trim() : '';
      if (source.trim() && !text) translationWarnings.push({path,kind:'missing'});
      if (/\p{Script=Han}/u.test(text)) translationWarnings.push({path,kind:'untranslated'});
      if (!text) return text;
      try {
        const sourceFacts = numericalFacts(source);
        const translatedFacts = numericalFacts(text);
        if (!sameNumericalFacts(sourceFacts, translatedFacts)) {
          if(options.numerical==='strict')throw new Error(`Changed numerical facts: ${path} (expected ${JSON.stringify(sourceFacts)}, received ${JSON.stringify(translatedFacts)})`);
          warnings.push({path,source,translated:text});
        }
      } catch(error) {
        if(options.numerical==='strict')throw error;
        warnings.push({path,source,translated:text});
      }
      return text;
    }
    if (Array.isArray(source)) {
      const rows = Array.isArray(candidate) ? candidate : [];
      const identityKey = source[0] && typeof source[0] === 'object'
        ? ('id' in source[0] ? 'id' : 'sourceId' in source[0] ? 'sourceId' : undefined) : undefined;
      if (identityKey) {
        // Locate each row by identity before restoring source order. Never assign a
        // short, unknown or reordered model row to a topic merely by its index.
        const positions = new Map(source.map((row,index)=>[row[identityKey],index]));
        const matched = new Map<number,unknown>();
        let previous = -1;
        for (const row of rows) {
          const id = row && typeof row === 'object' ? (row as Record<string,unknown>)[identityKey] : undefined;
          const index = positions.get(id);
          if (index === undefined || index <= previous) throw new Error(`Changed identity or order: ${path}`);
          matched.set(index,row);
          previous=index;
        }
        return source.map((item,index)=>validate(matched.get(index),item,key,`${path}[${index}]`,!matched.has(index)));
      }
      return source.map((item,index)=>validate(rows[index],item,key,`${path}[${index}]`,index>=rows.length));
    }
    if (source && typeof source === 'object') {
      const record = candidate && typeof candidate === 'object' && !Array.isArray(candidate) ? candidate as Record<string,unknown> : {};
      const missing = absent || candidate === undefined || candidate === null;
      return Object.fromEntries(Object.entries(source).filter(([field,item])=>field!=='translationWarnings'&&item!==undefined)
        .map(([field,item])=>[field,validate(record[field],item,field,path?`${path}.${field}`:field,missing)]));
    }
    return source;
  }
  const result=validate(value, original) as DailyShareCopy;
  if(translationWarnings.length)result.translationWarnings=translationWarnings;
  // A rejected identity draft never reaches the advisory callbacks.
  for(const warning of warnings)options.onNumericalWarning?.(warning);
  for(const warning of translationWarnings)options.onTranslationWarning?.(warning);
  return result;
}

export function getDailyShareCopy(report: WccatDailyReport, language: ShareLanguage, options:TranslationValidationOptions = {}): DailyShareCopy {
  if (language === 'zh') return buildDailyShareCopy(report);
  if (!report.shareEnglish) throw new Error('英文版尚未生成，请稍后再试。');
  return validateShareTranslation(report.shareEnglish, buildDailyShareCopy(report),options);
}

/** Normalize legacy saved copy before advertising completion; diagnostics need not be persisted. */
export function getDailyShareTranslationState(report:WccatDailyReport):'missing'|'partial'|'ready' {
  try {
    return isDailyShareTranslationComplete(getDailyShareCopy(report,'en'))?'ready':'partial';
  } catch {
    return 'missing';
  }
}
