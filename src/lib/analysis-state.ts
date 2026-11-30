import type {TopicAnalysis} from './topic-analysis';

/** Legacy local estimates and unavailable sections never become observed attitudes. */
export function analysisHasBattle(analysis?: TopicAnalysis): boolean {
  if (!analysis || analysis.model === 'local-rules' || analysis.analysisState === 'unavailable' || analysis.battleAvailable === false) return false;
  const battle = analysis.battle;
  return !!battle && [battle.redLabel, battle.blueLabel, battle.redRationale, battle.blueRationale]
    .every(text => typeof text === 'string' && !!text.trim()) &&
    [battle.redScore, battle.blueScore].every(score => typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100) &&
    battle.redScore + battle.blueScore > 0;
}
