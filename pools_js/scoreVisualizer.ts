import type { GemScoreV2Result } from "./gemScoreEngineV2.js";

export function visualizeScoreBreakdown(result: GemScoreV2Result) {
  if (!result) return;
  const entries = [
    { module: "Anti-Rug", score: `${result.breakdown.antiRug.score}/${result.breakdown.antiRug.maxScore}` },
    { module: "First Buyers", score: `${result.breakdown.firstBuyers.score}/${result.breakdown.firstBuyers.maxScore}` },
    { module: "Early Traction", score: `${result.breakdown.earlyTraction.score}/${result.breakdown.earlyTraction.maxScore}` },
    { module: "Holder Curve", score: `${result.breakdown.holderCurve.score}/${result.breakdown.holderCurve.maxScore}` },
    { module: "Sniper Risk", score: `${result.breakdown.sniperRisk.score}/${result.breakdown.sniperRisk.maxScore}` },
    { module: "Dev Reputation", score: `${result.breakdown.devReputation.score}/${result.breakdown.devReputation.maxScore}` },
    { module: "Exit Safety", score: `${result.breakdown.exitSafety.score}/${result.breakdown.exitSafety.maxScore}` },
    { module: "Narrative", score: `${result.breakdown.narrative.score}/${result.breakdown.narrative.maxScore}` },
    { module: "Community", score: `${result.breakdown.communityQuality.score}/${result.breakdown.communityQuality.maxScore}` },
    { module: "Tokenomics", score: `${result.breakdown.tokenomics.score}/${result.breakdown.tokenomics.maxScore}` },
  ];

  console.group(`🧠 Gem Score Breakdown (${result.totalScore}/100)`);
  entries.forEach((entry) => {
    console.log(`${entry.module.padEnd(16)} ${entry.score}`);
  });
  console.groupEnd();
}
