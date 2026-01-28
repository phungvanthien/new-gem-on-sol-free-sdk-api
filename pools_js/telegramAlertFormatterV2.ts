/**
 * Telegram Alert Formatter V2
 * Enhanced UX with archetype, entry/exit signals, sniper window, and expected outcomes
 */

import { GemScoreV2Result } from "./gemScoreEngineV2.js";
import { GemScoreResult } from "./gemScoreEngine.js";

export type Verdict = "BUY" | "WATCH" | "REJECT";
export type PlayStyle = "SCALP" | "SWING" | "HOLD" | "AVOID";
export type ExitRisk = "LOW" | "MEDIUM" | "HIGH";
export type Archetype = "CULT_MEME" | "SHORT_LIVED_MEME" | "FARM_TOKEN" | "POTENTIAL_GEM" | "DEAD_ON_ARRIVAL";

export interface GemScoreV2Extended {
  isV2: boolean;
  tokenName: string;
  symbol: string;
  source: string;
  ageMinutes: number;
  gemScore: number;
  verdict: Verdict;
  confidence: "low" | "medium" | "high";
  playStyle: PlayStyle;
  exitRisk: ExitRisk;
  archetype: Archetype;
  why: string[];
  entryNotes: string[];
  exitSignals: string[];
  scoreBreakdownV2?: {
    antiRug: { score: number; max: number };
    firstBuyers: { score: number; max: number };
    earlyTraction: { score: number; max: number };
    holderCurve: { score: number; max: number };
    sniperRisk: { score: number; max: number };
    devReputation: { score: number; max: number };
    exitSafety: { score: number; max: number };
    narrative: { score: number; max: number };
    community: { score: number; max: number };
    tokenomics: { score: number; max: number };
  };
  scoreBreakdownV1?: {
    antiRug: number;
    meme: number;
    traction: number;
    liquidity: number;
    dev: number;
    community: number;
    tokenomics: number;
  };
  redFlags: string[];
  communityVerdict: string;
}

export interface MarketData {
  tokenName?: string;
  tokenSymbol?: string;
  priceUsd?: number;
  priceSol?: number;
  marketCapUsd?: number;
  liquidityUsd?: number;
  supply?: number;
  solPriceUsd?: number | null;
  mintAuthority?: boolean;
  freezeAuthority?: boolean;
  lpBurned?: boolean;
  topHoldersPercent?: number;
  links?: {
    birdeye?: string;
    dexscreener?: string;
    solscan?: string;
    rugcheck?: string;
  };
}

function formatUsd(value?: number, digits = 2) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "N/A";
  return `$${value.toLocaleString(undefined, { maximumFractionDigits: digits })}`;
}

function formatPercent(value?: number) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "N/A";
  return `${value.toFixed(1)}%`;
}

function formatSupply(value?: number) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "N/A";
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toFixed(0);
}

function formatSol(value?: number, digits = 10) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "N/A";
  return `${value.toFixed(digits)} SOL`;
}

/**
 * Convert GemScoreV2Result to GemScoreV2Extended
 */
export function convertToExtended(
  gemScore: GemScoreV2Result | GemScoreResult,
  marketData: {
    tokenName?: string;
    tokenSymbol?: string;
    source?: string;
    ageMinutes?: number;
  }
): GemScoreV2Extended {
  const isV2 = 'playStyle' in gemScore;
  
  if (isV2) {
    const v2 = gemScore as GemScoreV2Result;
    
    // Convert play style
    let playStyle: PlayStyle = "SWING";
    if (v2.playStyle === 'SCALP_MEME') playStyle = "SCALP";
    else if (v2.playStyle === 'MOMENTUM') playStyle = "SWING";
    else if (v2.playStyle === 'SMART_MONEY') playStyle = "HOLD";
    else if (v2.playStyle === 'AVOID') playStyle = "AVOID";
    
    // Convert exit risk
    const exitRisk: ExitRisk = v2.riskProfile === 'LOW' ? 'LOW' : 
                                v2.riskProfile === 'MEDIUM' ? 'MEDIUM' : 'HIGH';
    
    // Determine verdict
    let verdict: Verdict = "WATCH";
    if (v2.totalScore >= 75) verdict = "BUY";
    else if (v2.totalScore < 40 || v2.playStyle === 'AVOID') verdict = "REJECT";
    
    // Determine archetype
    const archetype = determineArchetype(v2);
    
    // Generate why
    const why = generateWhy(v2);
    
    // Generate entry notes
    const entryNotes = generateEntryNotes(v2);
    
    // Generate exit signals
    const exitSignals = generateExitSignals(v2);
    
    // Get community verdict
    const communityVerdict = getCommunityVerdict(v2);
    
    return {
      isV2: true,
      tokenName: marketData.tokenName || v2.metadata.tokenSymbol || 'Unknown',
      symbol: v2.metadata.tokenSymbol || '',
      source: marketData.source || 'Unknown',
      ageMinutes: marketData.ageMinutes ?? v2.metadata.ageMinutes,
      gemScore: v2.totalScore,
      verdict,
      confidence: determineConfidence(v2),
      playStyle,
      exitRisk,
      archetype,
      why,
      entryNotes,
      exitSignals,
      scoreBreakdownV2: {
        antiRug: { score: v2.breakdown.antiRug.score, max: v2.breakdown.antiRug.maxScore },
        firstBuyers: { score: v2.breakdown.firstBuyers.score, max: v2.breakdown.firstBuyers.maxScore },
        earlyTraction: { score: v2.breakdown.earlyTraction.score, max: v2.breakdown.earlyTraction.maxScore },
        holderCurve: { score: v2.breakdown.holderCurve.score, max: v2.breakdown.holderCurve.maxScore },
        sniperRisk: { score: v2.breakdown.sniperRisk.score, max: v2.breakdown.sniperRisk.maxScore },
        devReputation: { score: v2.breakdown.devReputation.score, max: v2.breakdown.devReputation.maxScore },
        exitSafety: { score: v2.breakdown.exitSafety.score, max: v2.breakdown.exitSafety.maxScore },
        narrative: { score: v2.breakdown.narrative.score, max: v2.breakdown.narrative.maxScore },
        community: { score: v2.breakdown.communityQuality?.score || 0, max: v2.breakdown.communityQuality?.maxScore || 7 },
        tokenomics: { score: v2.breakdown.tokenomics.score, max: v2.breakdown.tokenomics.maxScore },
      },
      redFlags: v2.flags,
      communityVerdict,
    };
  } else {
    // V1 conversion
    const v1 = gemScore as GemScoreResult;
    
    let verdict: Verdict = "WATCH";
    if (v1.verdict === 'STRONG BUY' || v1.verdict === 'SPECULATIVE BUY') verdict = "BUY";
    else if (v1.verdict === 'REJECT' || v1.verdict === 'IGNORE') verdict = "REJECT";
    
    let playStyle: PlayStyle = "SWING";
    if (v1.total_score >= 75) playStyle = "HOLD";
    else if (v1.total_score < 40) playStyle = "AVOID";
    
    const exitRisk: ExitRisk = v1.scores.liquidity_volume < 5 ? 'HIGH' : 
                                v1.scores.liquidity_volume < 10 ? 'MEDIUM' : 'LOW';
    
    const archetype = determineArchetypeV1(v1);
    const why = generateWhyV1(v1);
    const entryNotes = generateEntryNotesV1(v1);
    const exitSignals = generateExitSignalsV1(v1);
    
    return {
      isV2: false,
      tokenName: marketData.tokenName || v1.token.symbol || 'Unknown',
      symbol: v1.token.symbol || '',
      source: marketData.source || 'Unknown',
      ageMinutes: marketData.ageMinutes ?? v1.token.age_minutes,
      gemScore: v1.total_score,
      verdict,
      confidence: v1.confidence_level,
      playStyle,
      exitRisk,
      archetype,
      why,
      entryNotes,
      exitSignals,
      scoreBreakdownV1: {
        antiRug: v1.scores.anti_rug,
        meme: v1.scores.meme_strength,
        traction: v1.scores.early_traction,
        liquidity: v1.scores.liquidity_volume,
        dev: v1.scores.dev_deployer,
        community: v1.scores.community_quality,
        tokenomics: v1.scores.tokenomics,
      },
      redFlags: v1.all_flags,
      communityVerdict: v1.breakdown?.community_quality?.verdict || 'Unknown',
    };
  }
}

/**
 * Determine archetype from V2 result
 */
function determineArchetype(result: GemScoreV2Result): Archetype {
  if (result.playStyle === 'AVOID' || result.totalScore < 30) {
    return "DEAD_ON_ARRIVAL";
  }
  
  if (result.breakdown.narrative.score >= 6 && result.breakdown.earlyTraction.score >= 10) {
    return "CULT_MEME";
  }
  
  if (result.breakdown.narrative.score >= 4 && result.totalScore >= 60) {
    return "SHORT_LIVED_MEME";
  }
  
  if (result.breakdown.devReputation.score >= 8 && result.breakdown.antiRug.score >= 20) {
    return "POTENTIAL_GEM";
  }
  
  if (result.breakdown.sniperRisk.score < 5) {
    return "FARM_TOKEN";
  }
  
  return "SHORT_LIVED_MEME";
}

/**
 * Determine archetype from V1 result
 */
function determineArchetypeV1(result: GemScoreResult): Archetype {
  if (result.total_score < 30) {
    return "DEAD_ON_ARRIVAL";
  }
  
  if (result.scores.meme_strength >= 8 && result.scores.early_traction >= 10) {
    return "CULT_MEME";
  }
  
  if (result.scores.meme_strength >= 5 && result.total_score >= 60) {
    return "SHORT_LIVED_MEME";
  }
  
  if (result.scores.dev_deployer >= 10 && result.scores.anti_rug >= 15) {
    return "POTENTIAL_GEM";
  }
  
  return "SHORT_LIVED_MEME";
}

/**
 * Generate why reasons
 */
function generateWhy(result: GemScoreV2Result): string[] {
  const reasons: string[] = [];
  
  if (result.breakdown.antiRug.score >= 20) {
    reasons.push("Strong safety fundamentals");
  } else if (result.breakdown.antiRug.score < 10) {
    reasons.push("Weak safety (LP/mint/freeze issues)");
  }
  
  if (result.breakdown.earlyTraction.score >= 10) {
    reasons.push("Strong early traction");
  } else if (result.breakdown.earlyTraction.score < 5) {
    reasons.push("Low early traction");
  }
  
  if (result.breakdown.firstBuyers.score >= 12) {
    reasons.push("Quality first buyers");
  }
  
  if (result.breakdown.narrative.score >= 5) {
    reasons.push("Good narrative fit");
  }
  
  return reasons.slice(0, 3);
}

function generateWhyV1(result: GemScoreResult): string[] {
  const reasons: string[] = [];
  
  if (result.scores.anti_rug >= 15) {
    reasons.push("Strong safety fundamentals");
  } else if (result.scores.anti_rug < 8) {
    reasons.push("Weak safety");
  }
  
  if (result.scores.early_traction >= 10) {
    reasons.push("Strong early traction");
  }
  
  if (result.scores.meme_strength >= 8) {
    reasons.push("Good meme narrative");
  }
  
  return reasons.slice(0, 3);
}

/**
 * Generate entry notes
 */
function generateEntryNotes(result: GemScoreV2Result): string[] {
  const notes: string[] = [];
  
  if (result.breakdown.sniperRisk.score < 5) {
    notes.push("High sniper bot activity detected");
  }
  
  if (result.breakdown.exitSafety.score < 4) {
    notes.push("Thin liquidity - exit carefully");
  }
  
  if (result.breakdown.firstBuyers.score >= 12) {
    notes.push("Smart money buying early");
  }
  
  if (result.breakdown.devReputation.score >= 8) {
    notes.push("Reputable deployer");
  }
  
  if (result.breakdown.holderCurve.score >= 7) {
    notes.push("Organic holder growth");
  }
  
  return notes.length > 0 ? notes : ["Standard entry conditions"];
}

function generateEntryNotesV1(result: GemScoreResult): string[] {
  const notes: string[] = [];
  
  if (result.scores.liquidity_volume < 5) {
    notes.push("Thin liquidity - exit carefully");
  }
  
  if (result.scores.dev_deployer >= 10) {
    notes.push("Reputable deployer");
  }
  
  return notes.length > 0 ? notes : ["Standard entry conditions"];
}

/**
 * Generate exit signals
 */
function generateExitSignals(result: GemScoreV2Result): string[] {
  const signals: string[] = [];
  
  if (result.breakdown.exitSafety.score < 4) {
    signals.push("Liquidity drops below 50 SOL");
  }
  
  if (result.breakdown.sniperRisk.score < 5) {
    signals.push("Sniper bots start dumping");
  }
  
  signals.push("Price drops 30% from entry");
  signals.push("Top holder sells >20%");
  
  if (result.playStyle === 'SCALP_MEME') {
    signals.push("Take profit at 2-3x");
  }
  
  return signals;
}

function generateExitSignalsV1(result: GemScoreResult): string[] {
  const signals: string[] = [];
  
  if (result.scores.liquidity_volume < 5) {
    signals.push("Liquidity drops below 50 SOL");
  }
  
  signals.push("Price drops 30% from entry");
  signals.push("Top holder sells >20%");
  
  return signals;
}

/**
 * Get community verdict
 */
function getCommunityVerdict(result: GemScoreV2Result): string {
  // Use community quality verdict if available
  if (result.breakdown.communityQuality && result.breakdown.communityQuality.notes.length > 0) {
    const score = result.breakdown.communityQuality.score;
    if (score >= 8) return "Strong cult vibe with active raids and daily voice chats";
    if (score >= 6) return "Active community with good coordination";
    if (score >= 3) return "Weak community, mostly price-focused";
    return "Mercenary community focused on price only";
  }
  
  // Fallback: use narrative as proxy
  if (result.breakdown.narrative.score >= 5) {
    return "Strong meme narrative";
  }
  return "Weak or no community";
}

/**
 * Determine confidence
 */
function determineConfidence(result: GemScoreV2Result): "low" | "medium" | "high" {
  const scoresWithData = [
    result.breakdown.antiRug.score > 0,
    result.breakdown.earlyTraction.score > 0,
    result.breakdown.firstBuyers.score > 0,
  ].filter(Boolean).length;
  
  if (scoresWithData >= 3) return "high";
  if (scoresWithData >= 2) return "medium";
  return "low";
}

/**
 * Determine sniper window
 */
export function getSniperWindow(result: GemScoreV2Result | GemScoreResult, ageMinutes: number): string {
  if (ageMinutes > 7) return "SKIP";
  if (ageMinutes <= 3) return "0–3m";
  return "3–7m";
}

/**
 * Get expected outcome
 */
export function getExpectedOutcome(result: GemScoreV2Result | GemScoreResult): {
  base: string;
  bull: string;
  failure: string;
} {
  const score = 'totalScore' in result ? result.totalScore : result.total_score;
  
  if (score >= 75) {
    return {
      base: "2–3x",
      bull: "5–10x",
      failure: "-50%",
    };
  } else if (score >= 60) {
    return {
      base: "1.5–2x",
      bull: "3–5x",
      failure: "-70%",
    };
  } else if (score >= 40) {
    return {
      base: "1.2–1.5x",
      bull: "2–3x",
      failure: "-80%",
    };
  } else {
    return {
      base: "0.5–1x",
      bull: "1.5–2x",
      failure: "-90%",
    };
  }
}

/**
 * Helper functions
 */
function verdictIcon(verdict: Verdict): string {
  if (verdict === "BUY") return "🟢";
  if (verdict === "WATCH") return "🟡";
  return "🔴";
}

function riskIcon(risk: ExitRisk): string {
  if (risk === "LOW") return "🟢";
  if (risk === "MEDIUM") return "🟡";
  return "🔴";
}

function antiRugMeaning(score: number): string {
  if (score <= 5) return "High rug risk";
  if (score <= 10) return "Very early, high risk";
  if (score <= 16) return "Acceptable gem risk";
  if (score <= 22) return "Strong early safety";
  return "Rare early-safe gem";
}

function antiRugNote(score: number, ageMinutes: number, flags: string[]): string {
  const meaning = antiRugMeaning(score);
  if (ageMinutes < 30) {
    if (flags.some(f => f.includes("LP_NOT_VERIFIED") || f.includes("LP_NOT_BURNED"))) {
      return `Early – LP not yet locked`;
    }
    return `Early – ${meaning}`;
  }
  return meaning;
}

function boolIcon(value: boolean | undefined): string {
  if (value === true) return "✅";
  if (value === false) return "❌";
  return "❓";
}

/**
 * Format Telegram Alert V2
 */
export function formatTelegramAlertV2(
  gem: GemScoreV2Extended,
  market: MarketData,
  sniperWindow: string,
  expectedOutcome: { base: string; bull: string; failure: string }
): string {
  const links = market.links || {};
  const linkParts: string[] = [];
  if (links.birdeye) linkParts.push(`<a href="${links.birdeye}">Birdeye</a>`);
  if (links.dexscreener) linkParts.push(`<a href="${links.dexscreener}">Dexscreener</a>`);
  if (links.solscan) linkParts.push(`<a href="${links.solscan}">Solscan</a>`);
  if (links.rugcheck) linkParts.push(`<a href="${links.rugcheck}">RugCheck</a>`);
  const recordedStatsLines = [
    `• Score: ${typeof gem.gemScore === "number" ? `${gem.gemScore}/100` : "N/A"}${gem.verdict ? ` (${gem.verdict})` : ""}`,
    `• Price (USD): ${formatUsd(market.priceUsd, 6)}`,
    `• Price (SOL): ${formatSol(market.priceSol, 10)}`,
    `• Liquidity: ${formatUsd(market.liquidityUsd)}`,
    `• Market Cap: ${formatUsd(market.marketCapUsd)}`,
    `• Supply: ${formatSupply(market.supply)}`,
    `• Top Holders: ${formatPercent(market.topHoldersPercent)}`,
    `• Age: ${typeof gem.ageMinutes === "number" ? `${gem.ageMinutes}m` : "N/A"}`,
    `• Logged for swap stats`
  ];
  
  return `🚨 <b>GEM SCORE v2 ALERT</b>

<b>${gem.tokenName} (${gem.symbol})</b>  
Source: ${gem.source} | ⏱ ${gem.ageMinutes}m | Archetype: <b>${gem.archetype.replace(/_/g, ' ')}</b>

${verdictIcon(gem.verdict)} <b>${gem.verdict}</b> — <b>${gem.gemScore}/100</b>  
🎯 Play Style: <b>${gem.playStyle}</b>  
${riskIcon(gem.exitRisk)} Exit Risk: <b>${gem.exitRisk}</b>  
📉 Confidence: ${gem.confidence}

--------------------------------
⏱ <b>SNIPER WINDOW</b>
Optimal Entry Window: <b>${sniperWindow}</b>

--------------------------------
📈 <b>EXPECTED OUTCOME</b>
Expected Move:
• Base: ${expectedOutcome.base}
• Bull: ${expectedOutcome.bull}
• Failure: ${expectedOutcome.failure}

--------------------------------
🧠 <b>WHY THIS SCORE</b>
${gem.why.map(w => `• ${w}`).join("\n")}

--------------------------------
📍 <b>ENTRY NOTES</b>
${gem.entryNotes.map(e => `• ${e}`).join("\n")}

--------------------------------
🚪 <b>EXIT SIGNALS</b>
${gem.exitSignals.map(e => `• ${e}`).join("\n")}

--------------------------------
📊 <b>MARKET</b>
• Price: $${market.priceUsd?.toFixed(6) || 'N/A'} ${market.priceSol ? `(${formatSol(market.priceSol, 10)})` : ""}  
• MC: $${market.marketCapUsd?.toLocaleString() || 'N/A'}  
• Liquidity: $${market.liquidityUsd?.toLocaleString(undefined, { maximumFractionDigits: 2 }) || 'N/A'}  
• Supply: ${market.supply ? (market.supply >= 1000000000 ? `${(market.supply / 1000000000).toFixed(2)}B` : market.supply >= 1000000 ? `${(market.supply / 1000000).toFixed(2)}M` : market.supply.toFixed(0)) : 'N/A'}

--------------------------------
🧾 <b>RECORDED STATS</b>
${recordedStatsLines.join("\n")}

--------------------------------
🛡️ <b>SAFETY</b>
Mint Authority: ${boolIcon(market.mintAuthority)}  
Freeze Authority: ${boolIcon(market.freezeAuthority)}  
LP Burned: ${market.lpBurned ? "✅ Yes" : "❌ No"}  
Top Holders: ${market.topHoldersPercent?.toFixed(1) || "N/A"}%  

--------------------------------
📈 <b>SCORE BREAKDOWN</b>
${gem.isV2 && gem.scoreBreakdownV2 ? [
`🛡 Anti-Rug: ${gem.scoreBreakdownV2.antiRug.score}/${gem.scoreBreakdownV2.antiRug.max} (${antiRugNote(gem.scoreBreakdownV2.antiRug.score, gem.ageMinutes, gem.redFlags)})`,
`🧪 First Buyers: ${gem.scoreBreakdownV2.firstBuyers.score}/${gem.scoreBreakdownV2.firstBuyers.max}`,
`📈 Early Traction: ${gem.scoreBreakdownV2.earlyTraction.score}/${gem.scoreBreakdownV2.earlyTraction.max}`,
`🧬 Holder Curve: ${gem.scoreBreakdownV2.holderCurve.score}/${gem.scoreBreakdownV2.holderCurve.max}`,
`🎯 Sniper Risk: ${gem.scoreBreakdownV2.sniperRisk.score}/${gem.scoreBreakdownV2.sniperRisk.max}`,
`🧠 Dev Reputation: ${gem.scoreBreakdownV2.devReputation.score}/${gem.scoreBreakdownV2.devReputation.max}`,
`🚪 Exit Safety: ${gem.scoreBreakdownV2.exitSafety.score}/${gem.scoreBreakdownV2.exitSafety.max}`,
`📚 Narrative: ${gem.scoreBreakdownV2.narrative.score}/${gem.scoreBreakdownV2.narrative.max}`,
`👥 Community: ${gem.scoreBreakdownV2.community.score}/${gem.scoreBreakdownV2.community.max}`,
`⚖ Tokenomics: ${gem.scoreBreakdownV2.tokenomics.score}/${gem.scoreBreakdownV2.tokenomics.max}`,
].join("  \n") : [
`🛡 Anti-Rug: ${gem.scoreBreakdownV1?.antiRug ?? 0}/20`,
`🎭 Meme: ${gem.scoreBreakdownV1?.meme ?? 0}/12`,
`📈 Traction: ${gem.scoreBreakdownV1?.traction ?? 0}/15`,
`💰 Liquidity: ${gem.scoreBreakdownV1?.liquidity ?? 0}/15`,
`🧠 Dev: ${gem.scoreBreakdownV1?.dev ?? 0}/15`,
`👥 Community: ${gem.scoreBreakdownV1?.community ?? 0}/10`,
`⚖ Tokenomics: ${gem.scoreBreakdownV1?.tokenomics ?? 0}/8`,
].join("  \n")}

${gem.isV2 && gem.scoreBreakdownV2 ? (() => {
  const total = gem.scoreBreakdownV2.antiRug.score +
    gem.scoreBreakdownV2.firstBuyers.score +
    gem.scoreBreakdownV2.earlyTraction.score +
    gem.scoreBreakdownV2.holderCurve.score +
    gem.scoreBreakdownV2.sniperRisk.score +
    gem.scoreBreakdownV2.devReputation.score +
    gem.scoreBreakdownV2.exitSafety.score +
    gem.scoreBreakdownV2.narrative.score +
    gem.scoreBreakdownV2.community.score +
    gem.scoreBreakdownV2.tokenomics.score;
  const max = gem.scoreBreakdownV2.antiRug.max +
    gem.scoreBreakdownV2.firstBuyers.max +
    gem.scoreBreakdownV2.earlyTraction.max +
    gem.scoreBreakdownV2.holderCurve.max +
    gem.scoreBreakdownV2.sniperRisk.max +
    gem.scoreBreakdownV2.devReputation.max +
    gem.scoreBreakdownV2.exitSafety.max +
    gem.scoreBreakdownV2.narrative.max +
    gem.scoreBreakdownV2.community.max +
    gem.scoreBreakdownV2.tokenomics.max;
  const cappedNote = total > 100 ? ` (capped from ${total}/${max})` : "";
  return `\n<b>Total:</b> ${gem.gemScore}/100${cappedNote}`;
})() : ""}  

--------------------------------
🚩 <b>RED FLAGS</b>
${gem.redFlags.length ? gem.redFlags.map(f => `• ${f.replace(/_/g, ' ')}`).join("\n") : "None"}

--------------------------------
👥 <b>COMMUNITY VERDICT</b>
${gem.communityVerdict}

--------------------------------
🔗 ${linkParts.length > 0 ? linkParts.join(" | ") : "No links available"}`.trim();
}
