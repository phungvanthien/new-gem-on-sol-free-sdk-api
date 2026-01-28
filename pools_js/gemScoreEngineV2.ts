/**
 * GemScore Engine V2
 * Production-grade scoring system for Solana gem hunting bot
 * 
 * Architecture:
 * - Modular scoring modules
 * - Play style classification
 * - Risk profile assessment
 * - Human-readable explanations
 */

import { Connection, PublicKey } from "@solana/web3.js";
import { analyzeAntiRugV2, AntiRugV2Result } from "./scoringV2/antiRugV2.js";
import { analyzeFirstBuyers, FirstBuyersResult } from "./scoringV2/firstBuyersScore.js";
import { analyzeEarlyTractionV2, EarlyTractionV2Result } from "./scoringV2/earlyTractionV2.js";
import { analyzeHolderCurve, HolderCurveResult } from "./scoringV2/holderCurveScore.js";
import { analyzeSniperRisk, SniperRiskResult } from "./scoringV2/sniperRiskScore.js";
import { analyzeDevReputation, DevReputationResult } from "./scoringV2/devReputationScore.js";
import { analyzeExitSafety, ExitSafetyResult } from "./scoringV2/exitSafetyScore.js";
import { analyzeNarrativeV2, NarrativeV2Result } from "./scoringV2/narrativeScoreV2.js";
import { analyzeCommunityScore, CommunityScoreResult } from "./scoringV2/communityScore.js";
import { analyzeTokenomics, TokenomicsResult } from "./scoringV2/tokenomicsScore.js";

export type PlayStyle = 'SCALP_MEME' | 'MOMENTUM' | 'SMART_MONEY' | 'AVOID';
export type RiskProfile = 'LOW' | 'MEDIUM' | 'HIGH';

export interface ScoreDetail {
  score: number;
  maxScore: number;
  notes: string[];
}

export interface GemScoreV2Result {
  totalScore: number; // 0-100
  playStyle: PlayStyle;
  riskProfile: RiskProfile;
  breakdown: {
    antiRug: ScoreDetail;
    firstBuyers: ScoreDetail;
    earlyTraction: ScoreDetail;
    holderCurve: ScoreDetail;
    sniperRisk: ScoreDetail;
    devReputation: ScoreDetail;
    exitSafety: ScoreDetail;
    narrative: ScoreDetail;
    communityQuality: ScoreDetail; // 0-10 points
    tokenomics: ScoreDetail;
  };
  metadata: {
    tokenMint: string;
    tokenSymbol: string;
    poolAddress: string | null;
    ageMinutes: number;
    evaluatedAt: number;
  };
  flags: string[];
  summary: string;
}

/**
 * Main entry point for GemScore Engine V2
 */
function clampScore(value: number, max: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(value, max));
}

export async function evaluateTokenV2(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  tokenSymbol: string,
  tokenName: string,
  poolCreationTime: number | null,
  source: string,
  quoteValue: number, // Liquidity in SOL
  creatorWallets: string[],
  deployerWallet: string | undefined,
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<GemScoreV2Result> {
  const runRpc = rpcLimiter?.run || ((fn: () => Promise<any>) => fn());
  const now = Math.floor(Date.now() / 1000);
  const ageMinutes = poolCreationTime ? Math.floor((now - poolCreationTime) / 60) : 0;

  const result: GemScoreV2Result = {
    totalScore: 0,
    playStyle: 'AVOID',
    riskProfile: 'HIGH',
    breakdown: {
      antiRug: { score: 0, maxScore: 23, notes: [] },
      firstBuyers: { score: 0, maxScore: 13, notes: [] },
      earlyTraction: { score: 0, maxScore: 12, notes: [] },
      holderCurve: { score: 0, maxScore: 9, notes: [] },
      sniperRisk: { score: 0, maxScore: 9, notes: [] },
      devReputation: { score: 0, maxScore: 8, notes: [] },
      exitSafety: { score: 0, maxScore: 7, notes: [] },
      narrative: { score: 0, maxScore: 6, notes: [] },
      communityQuality: { score: 0, maxScore: 7, notes: [] },
      tokenomics: { score: 0, maxScore: 6, notes: [] },
    },
    metadata: {
      tokenMint: tokenMint.toBase58(),
      tokenSymbol: tokenSymbol,
      poolAddress: poolAddress?.toBase58() || null,
      ageMinutes: ageMinutes,
      evaluatedAt: now,
    },
    flags: [],
    summary: '',
  };

  try {
    // [1] Anti-Rug Safety (23 points)
    try {
      const antiRugResult = await analyzeAntiRugV2(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime,
        runRpc
      );
      result.breakdown.antiRug = {
        score: clampScore(antiRugResult.score, result.breakdown.antiRug.maxScore),
        maxScore: 23,
        notes: antiRugResult.notes,
      };
      result.flags.push(...antiRugResult.flags);
    } catch (e: any) {
      result.breakdown.antiRug.notes.push(`⚠️ Anti-rug analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [2] First Buyers Quality (13 points)
    try {
      const firstBuyersResult = await analyzeFirstBuyers(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime,
        runRpc,
        creatorWallets
      );
      result.breakdown.firstBuyers = {
        score: clampScore(firstBuyersResult.score, result.breakdown.firstBuyers.maxScore),
        maxScore: 13,
        notes: firstBuyersResult.notes,
      };
      result.flags.push(...firstBuyersResult.flags);
    } catch (e: any) {
      result.breakdown.firstBuyers.notes.push(`⚠️ First buyers analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [3] On-chain Early Traction (12 points)
    try {
      const tractionResult = await analyzeEarlyTractionV2(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime,
        quoteValue,
        runRpc
      );
      result.breakdown.earlyTraction = {
        score: clampScore(tractionResult.score, result.breakdown.earlyTraction.maxScore),
        maxScore: 12,
        notes: tractionResult.notes,
      };
      result.flags.push(...tractionResult.flags);
    } catch (e: any) {
      result.breakdown.earlyTraction.notes.push(`⚠️ Early traction analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [4] Holder Curve Shape (9 points)
    try {
      const holderCurveResult = await analyzeHolderCurve(
        connection,
        tokenMint,
        poolCreationTime,
        runRpc
      );
      result.breakdown.holderCurve = {
        score: clampScore(holderCurveResult.score, result.breakdown.holderCurve.maxScore),
        maxScore: 9,
        notes: holderCurveResult.notes,
      };
      result.flags.push(...holderCurveResult.flags);
    } catch (e: any) {
      result.breakdown.holderCurve.notes.push(`⚠️ Holder curve analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [5] Sniper & Bot Risk (9 points)
    try {
      const sniperResult = await analyzeSniperRisk(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime,
        runRpc
      );
      result.breakdown.sniperRisk = {
        score: clampScore(sniperResult.score, result.breakdown.sniperRisk.maxScore),
        maxScore: 9,
        notes: sniperResult.notes,
      };
      result.flags.push(...sniperResult.flags);
    } catch (e: any) {
      result.breakdown.sniperRisk.notes.push(`⚠️ Sniper risk analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [6] Dev Reputation (8 points)
    try {
      if (deployerWallet) {
        const devRepResult = await analyzeDevReputation(
          connection,
          deployerWallet,
          tokenMint,
          poolCreationTime,
          runRpc,
          creatorWallets
        );
        result.breakdown.devReputation = {
          score: clampScore(devRepResult.score, result.breakdown.devReputation.maxScore),
          maxScore: 8,
          notes: devRepResult.notes,
        };
        result.flags.push(...devRepResult.flags);
      } else {
        result.breakdown.devReputation.notes.push('⚠️ Deployer wallet not available');
      }
    } catch (e: any) {
      result.breakdown.devReputation.notes.push(`⚠️ Dev reputation analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [7] Exit Liquidity Safety (7 points)
    try {
      const exitResult = await analyzeExitSafety(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime || Math.floor(Date.now() / 1000),
        10,
        runRpc
      );
      result.breakdown.exitSafety = {
        score: clampScore(exitResult.score, result.breakdown.exitSafety.maxScore),
        maxScore: 7,
        notes: exitResult.notes,
      };
      result.flags.push(...exitResult.flags);
    } catch (e: any) {
      result.breakdown.exitSafety.notes.push(`⚠️ Exit safety analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [8] Narrative & Meme Heuristic (6 points)
    try {
      const narrativeResult = await analyzeNarrativeV2(
        connection,
        tokenMint,
        poolAddress?.toBase58() || "",
        poolCreationTime || now,
        runRpc
      );
      result.breakdown.narrative = {
        score: clampScore(narrativeResult.score, result.breakdown.narrative.maxScore),
        maxScore: 6,
        notes: narrativeResult.notes,
      };
      result.flags.push(...narrativeResult.flags);
    } catch (e: any) {
      result.breakdown.narrative.notes.push(`⚠️ Narrative analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [9] Community Score (7 points)
    try {
      const communityResult = await analyzeCommunityScore(
        connection,
        {
          mint: tokenMint.toBase58(),
          poolAddress: poolAddress?.toBase58() || "",
          poolOpenTime: poolCreationTime || now,
        },
        runRpc
      );
      result.breakdown.communityQuality = {
        score: clampScore(communityResult.score, result.breakdown.communityQuality.maxScore),
        maxScore: 7,
        notes: communityResult.notes,
      };
      result.flags.push(...communityResult.flags);
    } catch (e: any) {
      result.breakdown.communityQuality.notes.push(`⚠️ Community score analysis failed: ${e?.message || 'Unknown'}`);
    }

    // [10] Tokenomics (6 points)
    try {
      const tokenomicsResult = await analyzeTokenomics(
        connection,
        tokenMint,
        runRpc
      );
      result.breakdown.tokenomics = {
        score: clampScore(tokenomicsResult.score, result.breakdown.tokenomics.maxScore),
        maxScore: 6,
        notes: tokenomicsResult.notes,
      };
      result.flags.push(...tokenomicsResult.flags);
    } catch (e: any) {
      result.breakdown.tokenomics.notes.push(`⚠️ Tokenomics analysis failed: ${e?.message || 'Unknown'}`);
    }

    // Calculate total score (100 points max)
    const sumScore = result.breakdown.antiRug.score +
      result.breakdown.firstBuyers.score +
      result.breakdown.earlyTraction.score +
      result.breakdown.holderCurve.score +
      result.breakdown.sniperRisk.score +
      result.breakdown.devReputation.score +
      result.breakdown.exitSafety.score +
      result.breakdown.narrative.score +
      result.breakdown.communityQuality.score +
      result.breakdown.tokenomics.score;
    result.totalScore = Math.min(100, Math.max(0, sumScore));

    // Determine play style
    result.playStyle = determinePlayStyle(result);
    
    // Determine risk profile
    result.riskProfile = determineRiskProfile(result);

    // Generate summary
    result.summary = generateSummary(result);

  } catch (error: any) {
    console.error(`❌ Error in GemScore Engine V2: ${error?.message || 'Unknown error'}`);
    if (error?.stack) console.error(`Stack:`, error.stack);
  }

  return result;
}

/**
 * Determine play style based on score breakdown
 */
function determinePlayStyle(result: GemScoreV2Result): PlayStyle {
  // Hard reject if anti-rug fails
  if (result.breakdown.antiRug.score < 10) {
    return 'AVOID';
  }

  const firstBuyers = result.breakdown.firstBuyers.score;
  const sniperRisk = result.breakdown.sniperRisk.score;
  const earlyTraction = result.breakdown.earlyTraction.score;
  const holderCurve = result.breakdown.holderCurve.score;
  const devReputation = result.breakdown.devReputation.score;

  // SCALP_MEME: High first buyers quality, low sniper risk, good early traction
  if (firstBuyers >= 12 && sniperRisk >= 8 && earlyTraction >= 10) {
    return 'SCALP_MEME';
  }

  // MOMENTUM: Strong traction + holder growth
  if (earlyTraction >= 12 && holderCurve >= 7) {
    return 'MOMENTUM';
  }

  // SMART_MONEY: Good dev reputation + first buyers quality
  if (devReputation >= 7 && firstBuyers >= 10) {
    return 'SMART_MONEY';
  }

  // AVOID: Everything else
  return 'AVOID';
}

/**
 * Determine risk profile based on score breakdown
 */
function determineRiskProfile(result: GemScoreV2Result): RiskProfile {
  const antiRug = result.breakdown.antiRug.score;
  const sniperRisk = result.breakdown.sniperRisk.score;
  const devReputation = result.breakdown.devReputation.score;
  const exitSafety = result.breakdown.exitSafety.score;

  // HIGH risk: Low anti-rug, high sniper risk, or low dev reputation
  if (antiRug < 15 || sniperRisk < 5 || devReputation < 4 || exitSafety < 4) {
    return 'HIGH';
  }

  // LOW risk: All critical metrics are good
  if (antiRug >= 20 && sniperRisk >= 8 && devReputation >= 7 && exitSafety >= 6) {
    return 'LOW';
  }

  // MEDIUM risk: Mixed signals
  return 'MEDIUM';
}

/**
 * Generate human-readable summary
 */
function generateSummary(result: GemScoreV2Result): string {
  const parts: string[] = [];

  parts.push(`Total Score: ${result.totalScore}/100`);
  parts.push(`Play Style: ${result.playStyle}`);
  parts.push(`Risk Profile: ${result.riskProfile}`);

  if (result.flags.length > 0) {
    parts.push(`Flags: ${result.flags.slice(0, 3).join(', ')}${result.flags.length > 3 ? '...' : ''}`);
  }

  return parts.join(' | ');
}
