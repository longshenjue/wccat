import type {TopicAnalysis} from './topic-analysis';

export const TOPIC_ANALYSIS_POLICY_VERSION = 2;

export function analysisHasProse(analysis?: TopicAnalysis): analysis is TopicAnalysis {
  return !!analysis && analysis.model !== 'local-rules' && analysis.analysisState !== 'unavailable' &&
    typeof analysis.detailedContent === 'string' && !!analysis.detailedContent.trim();
}

/** AI interpretations stay distinct from legacy rule estimates and unavailable sections. */
export function analysisHasBattle(analysis?: TopicAnalysis): boolean {
  if (!analysis || analysis.model === 'local-rules' || analysis.analysisState === 'unavailable' || analysis.battleAvailable === false) return false;
  const battle = analysis.battle;
  return !!battle && [battle.redLabel, battle.blueLabel]
    .every(text => typeof text === 'string' && !!text.trim()) &&
    [battle.redScore, battle.blueScore].every(score => typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100) &&
    battle.redScore + battle.blueScore > 0;
}
