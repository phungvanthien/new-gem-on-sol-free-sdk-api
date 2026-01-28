/**
 * Adapter to use GemScore Engine V2 alongside V1
 * Provides compatibility layer and migration path
 */

import { GemScoreV2Result, evaluateTokenV2 } from "../gemScoreEngineV2.js";
import { GemScoreResult } from "../gemScoreEngine.js";

/**
 * Convert V2 result to V1 format for backward compatibility
 */
export function convertV2ToV1(v2Result: GemScoreV2Result): GemScoreV2Result {
  // V2 already has the format we need, but we can add V1-compatible fields
  return v2Result;
}

/**
 * Format V2 result for Telegram display
 */
export function formatV2ForTelegram(result: GemScoreV2Result): string {
  const metadata = result.metadata || { tokenSymbol: "Unknown", tokenMint: "Unknown" };
  const tokenLabel = metadata.tokenSymbol
    ? `${metadata.tokenSymbol} (${metadata.tokenMint})`
    : metadata.tokenMint;
  const summary = result.summary || "No summary available";
  let msg = `\n💎 <b>GEM SCORE V2: ${result.totalScore ?? 0}/100</b>\n`;
  msg += `🔖 <b>Token:</b> ${tokenLabel}\n`;
  msg += `🪙 <b>Mint:</b> ${metadata.tokenMint || "Unknown" }\n`;
  msg += `🧾 <b>Contract:</b> ${metadata.tokenMint || "Unknown" }\n`;
  msg += `🎮 <b>Play Style: ${result.playStyle || "UNKNOWN"}</b>\n`;
  msg += `⚠️ <b>Risk Profile: ${result.riskProfile || "UNKNOWN"}</b>\n\n`;
  
  msg += `📊 <b>Score Breakdown:</b>\n`;
  msg += formatBreakdownLine("🛡️ Anti-Rug & Safety", result.breakdown.antiRug);
  msg += formatBreakdownLine("👥 First Buyers Quality", result.breakdown.firstBuyers);
  msg += formatBreakdownLine("📈 Early Traction", result.breakdown.earlyTraction);
  msg += formatBreakdownLine("📊 Holder Curve", result.breakdown.holderCurve);
  msg += formatBreakdownLine("🤖 Sniper Risk", result.breakdown.sniperRisk);
  msg += formatBreakdownLine("🧠 Dev Reputation", result.breakdown.devReputation);
  msg += formatBreakdownLine("🚪 Exit Safety", result.breakdown.exitSafety);
  msg += formatBreakdownLine("🎭 Narrative", result.breakdown.narrative);
  msg += formatBreakdownLine("👥 Community Quality", result.breakdown.communityQuality);

  if (result.flags.length > 0) {
    msg += `\n🚩 <b>Flags:</b>\n`;
    result.flags.slice(0, 5).forEach(flag => {
      msg += `• ${flag}\n`;
    });
  }

  msg += `\n📝 <b>Summary:</b> ${result.summary}\n`;

  return msg;
}

function formatBreakdownLine(label: string, detail?: { score?: number; max?: number }): string {
  const score = detail?.score ?? 0;
  const max = detail?.max ?? 0;
  return `• ${label}: ${score}/${max}\n`;
}
