import {newsroomPrompt} from './newsroom/prompts';
import {cleanGeneratedNewsValue} from './newsroom/prose';
import type { TopicGroup } from "./types";
import { sentimentLabel } from "./sentiment";
import type { ArticleContext } from "./fulltext";
import type {CommentExamples} from './comments/types';
import type {TopicReaderComment} from './topic-sharing/types';
import {analysisHasBattle,TOPIC_ANALYSIS_POLICY_VERSION} from './analysis-state';

export type BattleStance = {
  redLabel: string;
  blueLabel: string;
  redScore: number;
  blueScore: number;
  redRationale: string;
  blueRationale: string;
};

export type PlatformAnalysis = {
  sourceId: string;
  sourceName: string;
  attitude: string;
  stance: "red" | "blue" | "neutral";
  confidence: number;
  evidence: string;
};

export type TopicAnalysis = {
  analysisPolicyVersion?: number;
  analysisRefreshAttemptedVersion?: number;
  analysisState?: 'ready' | 'partial' | 'unavailable';
  battleAvailable?: boolean;
  sourceArticles?: ArticleContext[];
  readerComments?: TopicReaderComment[];
  validationWarnings?: string[];
  commentExamples?: CommentExamples;
  summary: string;
  detailedContent: string;
  outsiderContext: string;
  editorialTake?:string;
  battle: BattleStance;
  platformAnalyses: PlatformAnalysis[];
  model: string;
  changeReason?: string;
};

export type TopicAnalysisTrace = {
  provider: "deepseek" | "local";
  model: string;
  status: string;
  durationMs: number;
  usedFallback: boolean;
  error?: string;
  request: unknown;
  response: unknown;
};

const emptyBattle = (): BattleStance => ({
  redLabel: '', blueLabel: '', redScore: 0, blueScore: 0, redRationale: '', blueRationale: ''
});

export function buildFallbackTopicAnalysis(topic: TopicGroup): TopicAnalysis {
  return {
    summary: topic.title,
    detailedContent: '',
    outsiderContext: '',
    battle: emptyBattle(),
    battleAvailable: false,
    platformAnalyses: [],
    analysisState: 'unavailable',
    model: 'local-rules'
  };
}

export async function analyzeTopicWithDeepSeek(
  topic: TopicGroup,
  articleContexts: ArticleContext[] = [],
  previousAnalysis?: TopicAnalysis,
  onTrace?: (trace: TopicAnalysisTrace) => void
): Promise<TopicAnalysis> {
  const startedAt = Date.now();
  const apiKey = process.env.DEEPSEEK_API_KEY;
  const fallback = buildFallbackTopicAnalysis(topic);
  const stableFallback = {...fallback, sourceArticles: articleContexts};
  const model = process.env.DEEPSEEK_MODEL ?? "deepseek-flash";
  const requestBody = {
    model,
    response_format: { type: "json_object" },
    max_tokens: 8192,
    thinking: { type: "disabled" },
    messages: [
      {
        role: "system",
        content: buildAnalysisSystemPrompt()
      },
      {
        role: "user",
        content: JSON.stringify(toPromptPayload(topic, articleContexts, previousAnalysis), null, 2)
      }
    ],
    temperature: 0.35
  };

  if (!apiKey) {
    onTrace?.({
      provider: "local",
      model: "local-rules",
      status: "missing-api-key",
      durationMs: Date.now() - startedAt,
      usedFallback: true,
      error: "DEEPSEEK_API_KEY is not configured",
      request: requestBody,
      response: stableFallback
    });
    return stableFallback;
  }

  let correction = '';
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const request = attempt === 1 ? requestBody : {
      ...requestBody,
      messages: [...requestBody.messages, {
        role: "user",
        content: `上一次响应校验失败：${correction}。请重新依据上述材料输出完整 JSON 对象，修正指出的字段，正确转义字符串，不要输出 Markdown 或额外解释。`
      }]
    };
    let responseDetails: unknown;
    let failureStatus = "exception";
    try {
      const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        signal: AbortSignal.timeout(90000),
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json"
        },
        body: JSON.stringify(request)
      });

      if (!response.ok) {
        const errorText = await response.text();
        onTrace?.({
          provider: "deepseek", model, status: `http-${response.status}`,
          durationMs: Date.now() - startedAt, usedFallback: true,
          error: errorText.slice(0, 2000), request, response: errorText
        });
        return stableFallback;
      }

      const responseText = await response.text();
      responseDetails = { rawResponse: responseText };
      failureStatus = "invalid-json";
      const payload = JSON.parse(responseText) as {
        id?: string;
        choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
        usage?: unknown;
      };
      const choice = payload.choices?.[0];
      const content = choice?.message?.content;
      // Preserve the actual failed output for diagnosis without storing unnecessary reasoning text.
      responseDetails = { id: payload.id, finishReason: choice?.finish_reason, content, usage: payload.usage };
      if (choice?.finish_reason === "length") {
        failureStatus = "truncated-content";
        throw new Error("DeepSeek output reached the token limit");
      }
      if (typeof content !== "string" || !content.trim()) {
        failureStatus = "empty-content";
        throw new Error("DeepSeek returned blank content");
      }
      const parsed: unknown = JSON.parse(content);
      failureStatus = "invalid-analysis";
      const cleaned = cleanGeneratedNewsValue(parsed);
      const coreErrors = analysisCoreErrors(cleaned);
      if (coreErrors.length) throw new Error(`DeepSeek analysis validation: ${coreErrors.join('; ')}`);
      failureStatus = "exception";
      const analysis = {...normalizeAnalysis(cleaned, topic, model, previousAnalysis), sourceArticles: articleContexts};
      onTrace?.({
        provider: "deepseek", model, status: analysis.analysisState === 'partial' ? 'partial-analysis' : 'ok', durationMs: Date.now() - startedAt,
        usedFallback: false, error: analysis.validationWarnings?.join('; '), request, response: responseDetails
      });
      return analysis;
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      correction = message.slice(0, 1500);
      const retry = failureStatus !== "exception" && attempt < maxAttempts;
      onTrace?.({
        provider: "deepseek", model,
        status: `${failureStatus}${retry ? "-retrying" : ""}`,
        durationMs: Date.now() - startedAt, usedFallback: !retry,
        error: `${message} (attempt ${attempt}/${maxAttempts})`, request,
        response: responseDetails ?? { error: message }
      });
      if (!retry) return stableFallback;
    }
  }
  return stableFallback;
}

function analysisCoreErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['response must be a JSON object'];
  return ['detailedContent'].filter(key => !toStringValue(value[key]))
    .map(key => `${key} must be a nonempty string`);
}

function buildAnalysisSystemPrompt() {return newsroomPrompt('analysis');}

function toPromptPayload(topic: TopicGroup, articleContexts: ArticleContext[], previousAnalysis?: TopicAnalysis) {
  return {
    topic: {
      title: topic.title,
      heatScore: topic.heatScore,
      sentiment: sentimentLabel(topic.sentiment),
      officialPublicResonance: topic.officialPublicResonance,
      summary: topic.summary
    },
    sources: topic.occurrences.slice(0, 10).map((item) => ({
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      rank: item.rank,
      title: item.title,
      description: item.description,
      url: item.url,
      heatText: item.heatText,
      heatValue: item.heatValue,
      provider: item.provider,
      providerEndpoint: item.providerEndpoint,
      contentType: item.contentType
    })),
    supplementalEvidence: topic.supplementalEvidence?.slice(0,4)??[],
    articleContexts: articleContexts.map((context) => ({
      sourceId: context.sourceId,
      sourceName: context.sourceName,
      title: context.title,
      url: context.url,
      text: context.text
    })),
    previousAnalysis: previousAnalysis
      ? {
          summary: previousAnalysis.summary,
          battle: previousAnalysis.battle,
          platformAnalyses: previousAnalysis.platformAnalyses,
          model: previousAnalysis.model,
          changeReason: previousAnalysis.changeReason
        }
      : null
  };
}

function normalizeAnalysis(
  value: unknown,
  topic: TopicGroup,
  model: string,
  previousAnalysis?: TopicAnalysis
): TopicAnalysis {
  // Core fields were checked after prose cleaning; auxiliary sections are independent.
  const record = value as Record<string, unknown>;
  const warnings: string[] = [];
  if (!toStringValue(record.summary)) warnings.push('summary is missing; detailedContent retained');
  const battle = isRecord(record.battle) ? record.battle : {};
  const battleAvailable = ['redLabel', 'blueLabel'].every(key => !!toStringValue(battle[key])) &&
    isScore(battle.redScore) && isScore(battle.blueScore) && battle.redScore + battle.blueScore > 0;
  if (!battleAvailable) warnings.push('battle comparison unavailable; story retained');
  else if (!toStringValue(battle.redRationale) || !toStringValue(battle.blueRationale)) warnings.push('battle rationale is missing; labels and scores retained');
  if (!toStringValue(record.outsiderContext)) warnings.push('outsiderContext is missing');

  const sourceNames = new Map(topic.occurrences.slice(0, 10).map(item => [item.sourceId, item.sourceName]));
  const platforms = new Map<string, PlatformAnalysis>();
  if (!Array.isArray(record.platformAnalyses)) warnings.push('platformAnalyses must be an array');
  else record.platformAnalyses.forEach((item: unknown, index: number) => {
    const path = `platformAnalyses[${index}]`;
    if (!isRecord(item)) {warnings.push(`${path} must be an object`); return;}
    const sourceId = toStringValue(item.sourceId);
    const stance = normalizeStance(item.stance);
    const errors = [
      !sourceId || !sourceNames.has(sourceId) ? `${path}.sourceId must match a supplied source` : '',
      !toStringValue(item.attitude) ? `${path}.attitude is missing` : '',
      !toStringValue(item.evidence) ? `${path}.evidence is missing` : '',
      !stance ? `${path}.stance must be red, blue or neutral` : '',
      !isScore(item.confidence) ? `${path}.confidence must be a number in 0..100` : ''
    ].filter(Boolean);
    if (errors.length) {warnings.push(...errors); return;}
    if (!platforms.has(sourceId!)) platforms.set(sourceId!, {
      sourceId: sourceId!, sourceName: sourceNames.get(sourceId!)!,
      attitude: toStringValue(item.attitude)!, evidence: toStringValue(item.evidence)!,
      stance: stance!, confidence: item.confidence as number
    });
  });
  for (const sourceId of sourceNames.keys()) if (!platforms.has(sourceId)) warnings.push(`platformAnalyses missing valid source ${sourceId}`);
  const previous = analysisHasBattle(previousAnalysis) ? previousAnalysis : undefined;
  const scores = battleAvailable ? stabilizePair(normalizePair(battle.redScore as number, battle.blueScore as number), previous) : undefined;
  return {
    summary: toStringValue(record.summary) ?? '', detailedContent: toStringValue(record.detailedContent)!,
    outsiderContext: toStringValue(record.outsiderContext) ?? '',
    ...(toStringValue(record.editorialTake) ? {editorialTake: toStringValue(record.editorialTake)} : {}),
    battle: scores ? {
      redLabel: previous?.battle.redLabel || toStringValue(battle.redLabel)!,
      blueLabel: previous?.battle.blueLabel || toStringValue(battle.blueLabel)!,
      redRationale: toStringValue(battle.redRationale) ?? '', blueRationale: toStringValue(battle.blueRationale) ?? '',
      redScore: scores.red, blueScore: scores.blue
    } : emptyBattle(),
    battleAvailable,
    platformAnalyses: [...platforms.values()],
    analysisState: warnings.length ? 'partial' : 'ready',
    ...(warnings.length ? {validationWarnings: warnings} : {}),
    model,
    analysisPolicyVersion: TOPIC_ANALYSIS_POLICY_VERSION,
    changeReason: toStringValue(record.changeReason)
  };
}

function normalizePair(red: number, blue: number) {
  const total = red + blue;
  const normalizedRed = Math.round(red / total * 100);
  return {red: normalizedRed, blue: 100 - normalizedRed};
}

function stabilizePair(pair: {red: number; blue: number}, previousAnalysis?: TopicAnalysis) {
  if (!previousAnalysis) return pair;
  const previousPair = normalizePair(previousAnalysis.battle.redScore, previousAnalysis.battle.blueScore);
  const parsed = Number(process.env.WCCAT_AI_STABLE_SCORE_DELTA ?? 10);
  const maxDelta = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 10;
  const red = Math.max(previousPair.red - maxDelta, Math.min(previousPair.red + maxDelta, pair.red));
  return {red, blue: 100 - red};
}

function isScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}
function toStringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function normalizeStance(value: unknown): PlatformAnalysis['stance'] | undefined {
  if (value === 'red' || value === 'blue' || value === 'neutral') return value;
  // Only unambiguous equivalents are normalized; free-text opinion is never guessed.
  if (value === '中性' || value === '中立') return 'neutral';
  return undefined;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
