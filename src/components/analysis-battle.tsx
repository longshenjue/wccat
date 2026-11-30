import type {TopicAnalysis} from '@/lib/topic-analysis';
import {analysisHasBattle} from '@/lib/analysis-state';

/** Keep the comparison visible without inventing values when interpretation is absent. */
export function AnalysisBattle({analysis}:{analysis?:TopicAnalysis}) {
 const battle=analysisHasBattle(analysis)?analysis!.battle:undefined;
 if(!battle)return <section className="versus-panel versus-pending" aria-label="情绪能量">
  <div className="energy-pending-heading"><strong>情绪能量</strong><span>暂无可用分值</span></div>
  <div className="energy-pending-track" aria-hidden="true"/>
 </section>;
 return <section className="versus-panel" aria-label="情绪能量">
  <div className="versus-labels"><strong>{battle.redLabel}</strong><em>VS</em><strong>{battle.blueLabel}</strong></div>
  <div className="energy-duel" aria-label="AI 观点解读，非民意统计">
   <div className="energy red-energy" style={{width:`${battle.redScore}%`}}/>
   <div className="energy blue-energy" style={{width:`${battle.blueScore}%`}}/>
   <span className="energy-score red-score">{battle.redScore}</span><span className="energy-score blue-score">{battle.blueScore}</span>
  </div>
  <p className="comment-sampling-note">AI 观点解读，非民意统计。</p>
  {battle.redRationale?.trim()||battle.blueRationale?.trim()?<div className="duel-rationale">
   {battle.redRationale?.trim()?<p>{battle.redRationale}</p>:null}
   {battle.blueRationale?.trim()?<p>{battle.blueRationale}</p>:null}
  </div>:null}
 </section>;
}
