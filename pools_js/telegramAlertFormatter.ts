/**
 * Telegram Alert Formatter
 * UX-optimized formatting for mobile-first, scan-speed focused alerts
 */

import { GemScoreV2Result } from "./gemScoreEngineV2.js";
import { GemScoreResult } from "./gemScoreEngine.js";

interface MarketData {
  tokenName?: string;
  tokenSymbol?: string;
  price?: number;
  priceUsd?: number;
  marketCap?: number;
  liquidity?: number; // SOL
  supply?: number;
  poolAddress?: string;
  source?: string;
  ageMinutes?: number;
  topHolders?: Array<{ address: string; percent: number; solBalance?: number }>;
  devAllocation?: number;
  mintAuthority?: string;
  freezeAuthority?: string;
  lpBurned?: boolean;
  tokenMint?: string;
  tokenLaunchInfo?: string;
  tokenCreators?: string;
  holdersInfo?: string;
}

/**
 * Format alert with UX-optimized structure
 */
export function formatTelegramAlert(
  gemScore: GemScoreV2Result | GemScoreResult | null,
  marketData: MarketData
): string {
  if (!gemScore) {
    return "⚠️ Gem Score not available";
  }

  // Determine if V2 or V1
  const isV2 = 'playStyle' in gemScore;
  const totalScore = isV2 ? (gemScore as GemScoreV2Result).totalScore : (gemScore as GemScoreResult).total_score;
  const verdict = isV2 
    ? determineVerdictV2(gemScore as GemScoreV2Result)
    : (gemScore as GemScoreResult).verdict;
  
  // Color indicator
  const colorEmoji = totalScore >= 70 ? '🟢' : totalScore >= 40 ? '🟡' : '🔴';
  
  // Build alert
  let msg = `🧠 <b>GEM SCAN ALERT</b>\n\n`;
  
  // LAYER 1: TL;DR SIGNAL (top 20%)
  msg += buildTLDRSection(gemScore, marketData, colorEmoji, isV2);
  
  // LAYER 2: TRADE CONTEXT
  msg += buildTradeContextSection(marketData);
  
  // LAYER 3: RISK & SAFETY SNAPSHOT
  msg += buildRiskSnapshotSection(gemScore, marketData, isV2);
  
  // LAYER 4: DEEP DIVE (optional scan)
  msg += buildDeepDiveSection(gemScore, marketData, isV2);
  
  return msg;
}

/**
 * LAYER 1: TL;DR SIGNAL
 */
function buildTLDRSection(
  gemScore: GemScoreV2Result | GemScoreResult,
  marketData: MarketData,
  colorEmoji: string,
  isV2: boolean
): string {
  let msg = '';
  
  // Token name + symbol
  const tokenName = marketData.tokenName || 'Unknown Token';
  const tokenSymbol = marketData.tokenSymbol || '';
  msg += `<b>${tokenName}${tokenSymbol ? ` (${tokenSymbol})` : ''}</b>\n`;
  
  // Source + Age
  if (marketData.source) {
    msg += `Source: ${marketData.source}`;
  }
  if (marketData.ageMinutes !== undefined) {
    msg += ` | ⏱ Age: ${marketData.ageMinutes}m`;
  }
  msg += '\n\n';
  
  // Gem Score + Verdict
  const totalScore = isV2 ? (gemScore as GemScoreV2Result).totalScore : (gemScore as GemScoreResult).total_score;
  msg += `${colorEmoji} <b>GEM SCORE: ${totalScore} / 100</b>\n`;
  
  const verdict = isV2 
    ? determineVerdictV2(gemScore as GemScoreV2Result)
    : (gemScore as GemScoreResult).verdict;
  const verdictEmoji = verdict === 'STRONG BUY' || verdict === 'BUY' ? '✅' : 
                       verdict === 'WATCH' || verdict === 'SPECULATIVE BUY' ? '⚠️' : '❌';
  msg += `${verdictEmoji} <b>VERDICT: ${verdict}</b>\n`;
  
  // Play Style (V2 only)
  if (isV2) {
    const v2Result = gemScore as GemScoreV2Result;
    msg += `🎯 <b>Play Style: ${v2Result.playStyle.replace(/_/g, ' ')}</b>\n`;
    msg += `⚠️ <b>Risk Profile: ${v2Result.riskProfile}</b>\n`;
  } else {
    const v1Result = gemScore as GemScoreResult;
    msg += `📊 Confidence: ${v1Result.confidence_level.toUpperCase()}\n`;
  }
  
  msg += '\n';
  
  // Why? (Top 3 decisive factors)
  msg += `<b>Why?</b>\n`;
  const topReasons = getTopReasons(gemScore, isV2);
  topReasons.forEach(reason => {
    msg += `• ${reason}\n`;
  });
  
  msg += '\n';
  
  // Suggested Action
  const action = getSuggestedAction(gemScore, isV2);
  msg += `⚠️ <b>Action: ${action}</b>\n\n`;
  
  return msg;
}

/**
 * LAYER 2: TRADE CONTEXT
 */
function buildTradeContextSection(marketData: MarketData): string {
  let msg = `📊 <b>MARKET SNAPSHOT</b>\n`;
  
  if (marketData.priceUsd !== undefined) {
    msg += `• Price: $${marketData.priceUsd.toFixed(6)}\n`;
  }
  
  if (marketData.marketCap !== undefined) {
    const marketCapFormatted = marketData.marketCap >= 1000000 
      ? `$${(marketData.marketCap / 1000000).toFixed(2)}M`
      : marketData.marketCap >= 1000
      ? `$${(marketData.marketCap / 1000).toFixed(1)}K`
      : `$${marketData.marketCap.toFixed(0)}`;
    msg += `• Market Cap: ${marketCapFormatted}\n`;
  }
  
  if (marketData.liquidity !== undefined) {
    msg += `• Liquidity: ${marketData.liquidity.toFixed(1)} SOL\n`;
  }
  
  if (marketData.supply !== undefined) {
    const supplyFormatted = marketData.supply >= 1000000000
      ? `${(marketData.supply / 1000000000).toFixed(2)}B`
      : marketData.supply >= 1000000
      ? `${(marketData.supply / 1000000).toFixed(2)}M`
      : `${marketData.supply.toFixed(0)}`;
    msg += `• Supply: ${supplyFormatted}\n`;
  }
  
  msg += '\n';
  
  return msg;
}

/**
 * LAYER 3: RISK & SAFETY SNAPSHOT
 */
function buildRiskSnapshotSection(
  gemScore: GemScoreV2Result | GemScoreResult,
  marketData: MarketData,
  isV2: boolean
): string {
  let msg = `🛡️ <b>RISK CHECK</b>\n`;
  
  // Mint Authority
  const mintStatus = marketData.mintAuthority?.toLowerCase().includes('no') || 
                     marketData.mintAuthority?.toLowerCase().includes('revoked') ? '✅' : '❌';
  const mintText = marketData.mintAuthority || 'Unknown';
  const mintRevoked = mintText.toLowerCase().includes('no') || mintText.toLowerCase().includes('revoked');
  msg += `Mint Authority: ${mintStatus} ${mintRevoked ? 'Revoked' : 'Active'}\n`;
  
  // Freeze Authority
  const freezeStatus = marketData.freezeAuthority?.toLowerCase().includes('no') || 
                       marketData.freezeAuthority?.toLowerCase().includes('revoked') ? '✅' : '❌';
  const freezeText = marketData.freezeAuthority || 'Unknown';
  const freezeRevoked = freezeText.toLowerCase().includes('no') || freezeText.toLowerCase().includes('revoked');
  msg += `Freeze Authority: ${freezeStatus} ${freezeRevoked ? 'Revoked' : 'Active'}\n`;
  
  // LP Status
  const lpStatus = marketData.lpBurned === true ? '✅' : '❌';
  msg += `LP Burned / Locked: ${lpStatus} ${marketData.lpBurned === true ? 'Yes' : 'No'}\n`;
  
  // Top Holders
  if (marketData.topHolders && marketData.topHolders.length > 0) {
    const top6Percent = marketData.topHolders
      .slice(0, 6)
      .reduce((sum, h) => sum + h.percent, 0);
    msg += `Top 6 Holders: ~${top6Percent.toFixed(1)}%\n`;
  }
  
  // Dev Allocation
  if (marketData.devAllocation !== undefined) {
    msg += `Dev Allocation: ${marketData.devAllocation.toFixed(2)}%\n`;
  } else {
    msg += `Dev Allocation: Unknown\n`;
  }
  
  // Exit Risk (V2 only) - already shown in TL;DR, but add detail here
  if (isV2) {
    const v2Result = gemScore as GemScoreV2Result;
    const exitScore = v2Result.breakdown.exitSafety.score;
    const exitRisk = exitScore >= 6 ? 'LOW' : exitScore >= 4 ? 'MEDIUM' : 'HIGH';
    const exitEmoji = exitRisk === 'LOW' ? '✅' : exitRisk === 'MEDIUM' ? '⚠️' : '❌';
    msg += `🚪 Exit Risk: ${exitEmoji} ${exitRisk}`;
    if (exitRisk === 'HIGH') {
      msg += ` (thin LP)`;
    } else if (exitRisk === 'MEDIUM') {
      msg += ` (moderate liquidity)`;
    }
    msg += `\n`;
  }
  
  msg += '\n';
  
  return msg;
}

/**
 * LAYER 4: DEEP DIVE
 */
function buildDeepDiveSection(
  gemScore: GemScoreV2Result | GemScoreResult,
  marketData: MarketData,
  isV2: boolean
): string {
  let msg = '';
  
  // Score Breakdown
  msg += `📈 <b>SCORE BREAKDOWN</b>\n`;
  
  if (isV2) {
    const v2Result = gemScore as GemScoreV2Result;
    msg += `🛡️ Anti-Rug & Safety: ${v2Result.breakdown.antiRug.score}/${v2Result.breakdown.antiRug.maxScore}\n`;
    msg += `👥 First Buyers Quality: ${v2Result.breakdown.firstBuyers.score}/${v2Result.breakdown.firstBuyers.maxScore}\n`;
    msg += `📈 Early Traction: ${v2Result.breakdown.earlyTraction.score}/${v2Result.breakdown.earlyTraction.maxScore}\n`;
    msg += `📊 Holder Curve: ${v2Result.breakdown.holderCurve.score}/${v2Result.breakdown.holderCurve.maxScore}\n`;
    msg += `🤖 Sniper Risk: ${v2Result.breakdown.sniperRisk.score}/${v2Result.breakdown.sniperRisk.maxScore}\n`;
    msg += `🧠 Dev Reputation: ${v2Result.breakdown.devReputation.score}/${v2Result.breakdown.devReputation.maxScore}\n`;
    msg += `🚪 Exit Safety: ${v2Result.breakdown.exitSafety.score}/${v2Result.breakdown.exitSafety.maxScore}\n`;
    msg += `🎭 Narrative: ${v2Result.breakdown.narrative.score}/${v2Result.breakdown.narrative.maxScore}\n`;
  } else {
    const v1Result = gemScore as GemScoreResult;
    msg += `🛡️ Anti-Rug & Safety: ${v1Result.scores.anti_rug}/20\n`;
    msg += `🎭 Meme Strength: ${v1Result.scores.meme_strength}/12\n`;
    msg += `📈 Early Traction: ${v1Result.scores.early_traction}/15\n`;
    msg += `💰 Liquidity & Volume: ${v1Result.scores.liquidity_volume}/15\n`;
    msg += `🧠 Dev & Deployer: ${v1Result.scores.dev_deployer}/15\n`;
    msg += `👥 Community Quality: ${v1Result.scores.community_quality}/10\n`;
    msg += `⚖️ Tokenomics: ${v1Result.scores.tokenomics}/8\n`;
  }
  
  msg += '\n';
  
  // Red Flags
  const flags = isV2 ? (gemScore as GemScoreV2Result).flags : (gemScore as GemScoreResult).all_flags;
  if (flags && flags.length > 0) {
    msg += `🚩 <b>RED FLAGS</b>\n`;
    flags.slice(0, 5).forEach(flag => {
      msg += `• ${flag}\n`;
    });
    msg += '\n';
  }
  
  // Community Signal (V1 only)
  if (!isV2) {
    const v1Result = gemScore as GemScoreResult;
    if (v1Result.breakdown?.community_quality?.verdict) {
      msg += `👥 <b>COMMUNITY SIGNAL</b>\n`;
      msg += `${v1Result.breakdown.community_quality.verdict}\n\n`;
    }
  }
  
  // Tools / Links
  msg += `🔗 <b>TOOLS</b>\n`;
  if (marketData.tokenMint) {
    msg += `<a href="https://birdeye.so/token/${marketData.tokenMint}?chain=solana">Birdeye</a> | `;
    msg += `<a href="https://dexscreener.com/solana/${marketData.tokenMint}">Dexscreener</a> | `;
    msg += `<a href="https://solscan.io/token/${marketData.tokenMint}">Solscan</a> | `;
    msg += `<a href="https://rugcheck.xyz/tokens/${marketData.tokenMint}">RugCheck</a>\n`;
  }
  if (marketData.poolAddress) {
    msg += `<a href="https://solscan.io/account/${marketData.poolAddress}">View Pool</a>\n`;
  }
  
  // Add token launch info and creators if available (after tools)
  if (marketData.tokenLaunchInfo && marketData.tokenLaunchInfo.trim().length > 0) {
    msg += '\n' + marketData.tokenLaunchInfo + '\n';
  }
  
  if (marketData.tokenCreators && marketData.tokenCreators.trim().length > 0) {
    msg += '\n' + marketData.tokenCreators + '\n';
  }
  
  return msg;
}

/**
 * Determine verdict from score
 */
function determineVerdictV2(gemScore: GemScoreV2Result): string {
  if (gemScore.playStyle === 'AVOID') {
    return 'REJECT';
  }
  
  const score = gemScore.totalScore;
  if (score >= 75) {
    return 'STRONG BUY';
  } else if (score >= 60) {
    return 'SPECULATIVE BUY';
  } else if (score >= 40) {
    return 'WATCH';
  } else {
    return 'REJECT';
  }
}

/**
 * Get top 3 decisive factors
 */
function getTopReasons(
  gemScore: GemScoreV2Result | GemScoreResult,
  isV2: boolean
): string[] {
  const reasons: string[] = [];
  
  if (isV2) {
    const v2Result = gemScore as GemScoreV2Result;
    
    // Check anti-rug first (most critical)
    if (v2Result.breakdown.antiRug.score < 10) {
      reasons.push('LP not burned or mint/freeze authority active');
    }
    
    // Check other low scores
    if (v2Result.breakdown.firstBuyers.score < 5) {
      reasons.push('Low first buyers quality');
    }
    
    if (v2Result.breakdown.earlyTraction.score < 5) {
      reasons.push('Zero early traction');
    }
    
    if (v2Result.breakdown.exitSafety.score < 4) {
      reasons.push('High exit risk (thin liquidity)');
    }
    
  } else {
    const v1Result = gemScore as GemScoreResult;
    
    if (v1Result.scores.anti_rug < 8) {
      reasons.push('LP not burned or authorities active');
    }
    
    if (v1Result.scores.early_traction < 5) {
      reasons.push('Zero early traction');
    }
    
    if (v1Result.scores.liquidity_volume < 5) {
      reasons.push('Low liquidity');
    }
  }
  
  // Fill up to 3 reasons
  while (reasons.length < 3 && (isV2 ? (gemScore as GemScoreV2Result).flags.length > 0 : (gemScore as GemScoreResult).all_flags.length > 0)) {
    const flags = isV2 ? (gemScore as GemScoreV2Result).flags : (gemScore as GemScoreResult).all_flags;
    if (flags.length > reasons.length) {
      reasons.push(flags[reasons.length].replace(/_/g, ' ').toLowerCase());
    } else {
      break;
    }
  }
  
  return reasons.slice(0, 3);
}

/**
 * Get suggested action
 */
function getSuggestedAction(
  gemScore: GemScoreV2Result | GemScoreResult,
  isV2: boolean
): string {
  if (isV2) {
    const v2Result = gemScore as GemScoreV2Result;
    
    if (v2Result.playStyle === 'AVOID') {
      return 'IGNORE – Unsafe mint control or low scores';
    }
    
    if (v2Result.breakdown.antiRug.score < 10) {
      return 'IGNORE – Unsafe mint control';
    }
    
    if (v2Result.totalScore >= 75) {
      return 'BUY – Strong signal';
    } else if (v2Result.totalScore >= 60) {
      return 'WATCH / SMALL BUY – Speculative';
    } else if (v2Result.totalScore >= 40) {
      return 'WATCH – Monitor for improvements';
    } else {
      return 'IGNORE – Low score';
    }
  } else {
    const v1Result = gemScore as GemScoreResult;
    
    if (v1Result.verdict === 'REJECT') {
      return 'IGNORE – Unsafe or low score';
    } else if (v1Result.verdict === 'STRONG BUY') {
      return 'BUY – Strong signal';
    } else if (v1Result.verdict === 'SPECULATIVE BUY') {
      return 'WATCH / SMALL BUY – Speculative';
    } else if (v1Result.verdict === 'WATCH') {
      return 'WATCH – Monitor for improvements';
    } else {
      return 'IGNORE – Low score';
    }
  }
}
