import { Connection, PublicKey } from "@solana/web3.js";
import { analyzeAntiRug, AntiRugResult } from "./antiRugScoring.js";
import { analyzeMemeStrength, MemeStrengthResult } from "./memeStrengthScoring.js";
import { analyzeEarlyTraction, EarlyTractionResult } from "./earlyTractionScoring.js";
import { analyzeLiquidityVolume, LiquidityVolumeResult } from "./liquidityVolumeScoring.js";
import { analyzeDevBehavior, DevBehaviorResult } from "./devBehaviorScoring.js";
import { scoreCommunityQuality, CommunityScore } from "./communityQualityScoring.js";
import { analyzeDeployerSmartMoney, DeployerSmartMoneyResult } from "./deployerSmartMoneyScoring.js";
import { scoreTokenomicsFair, TokenomicsScoreResult } from "./tokenomicsScoring.js";

export interface GemScoreResult {
  token: {
    mint: string;
    symbol: string;
    age_minutes: number;
  };
  scores: {
    anti_rug: number;          // 0–20 (consolidated from 25)
    meme_strength: number;      // 0–12 (consolidated from 20)
    early_traction: number;     // 0–15 (kept same)
    liquidity_volume: number;   // 0–15 (consolidated from 20)
    dev_deployer: number;        // 0–15 (consolidated Dev Behavior + Deployer Smart Money)
    community_quality: number;   // 0–10 (kept same, includes Social Momentum)
    tokenomics: number;         // 0–8 (increased from 4)
  };
  total_score: number;         // 0–100 (consolidated from 122)
  verdict: "REJECT" | "IGNORE" | "WATCH" | "SPECULATIVE BUY" | "STRONG BUY";
  all_flags: string[];
  confidence_level: "low" | "medium" | "high";
    breakdown: {
      anti_rug: AntiRugResult;
      meme_strength: MemeStrengthResult;
      early_traction: any; // EarlyTractionResult
      liquidity_volume: LiquidityVolumeResult;
      dev_deployer: any; // Consolidated DevBehaviorResult + DeployerSmartMoneyResult
      community_quality: CommunityScore;
      tokenomics: TokenomicsScoreResult;
    };
}

/**
 * Main Gem Score Engine
 * Aggregates all scoring modules into a final 0-100 score
 */
export async function calculateGemScore(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  tokenSymbol: string,
  poolCreationTime: number | null,
  source: string,
  tokenName: string,
  quoteValue: number,  // Liquidity in SOL
  creatorWallets: string[],
  deployerWallet?: string,  // Optional deployer wallet address
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<GemScoreResult> {
  const result: GemScoreResult = {
    token: {
      mint: tokenMint.toBase58(),
      symbol: tokenSymbol,
      age_minutes: poolCreationTime ? Math.floor((Date.now() / 1000 - poolCreationTime) / 60) : 0,
    },
    scores: {
      anti_rug: 0,
      meme_strength: 0,
      early_traction: 0,
      liquidity_volume: 0,
      dev_deployer: 0,
      community_quality: 0,
      tokenomics: 0,
    },
    total_score: 0,
    verdict: "IGNORE",
    all_flags: [],
    confidence_level: "low",
    breakdown: {} as any,
  };

  try {
    // [1] Anti-Rug & Basic Safety (0–25 points)
    try {
      // Get token supply for anti-rug scoring
      let tokenSupply = 0;
      try {
        const mintInfo = await rpcLimiter?.run(() => 
          connection.getParsedAccountInfo(tokenMint, "confirmed")
        ) || { value: null };
        const parsed: any = mintInfo.value?.data;
        const info = parsed?.parsed?.info;
        tokenSupply = info?.supply ? parseInt(info.supply) : 0;
      } catch (e) {
        // Continue with 0 supply
      }

      const antiRugResult = await analyzeAntiRug(
        connection,
        tokenMint,
        poolAddress,
        tokenSupply,
        poolCreationTime,
        rpcLimiter
      );
      result.breakdown.anti_rug = antiRugResult;
      result.scores.anti_rug = antiRugResult.score;
      result.all_flags.push(...antiRugResult.redFlags);
    } catch (e: any) {
      console.warn(`⚠️ Anti-rug scoring failed: ${e?.message || "Unknown"}`);
    }

    // [2] Meme Strength & Narrative Timing (0–20 points)
    try {
      const memeStrengthResult = await analyzeMemeStrength(
        connection,
        tokenMint,
        poolAddress,
        source,
        poolCreationTime,
        tokenName,
        tokenSymbol,
        rpcLimiter
      );
      result.breakdown.meme_strength = memeStrengthResult;
      result.scores.meme_strength = memeStrengthResult.meme_strength_score;
    } catch (e: any) {
      console.warn(`⚠️ Meme strength scoring failed: ${e?.message || "Unknown"}`);
    }

    // [3] Early Traction (0–15 points) - consolidated from multiple modules
    try {
      const earlyTractionResult = await analyzeEarlyTraction(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime,
        rpcLimiter
      );
      result.breakdown.early_traction = earlyTractionResult;
      result.scores.early_traction = earlyTractionResult.score;
      result.all_flags.push(...earlyTractionResult.flags);
    } catch (e: any) {
      console.warn(`⚠️ Early traction scoring failed: ${e?.message || "Unknown"}`);
    }

    // [4] Liquidity & Volume Quality (0–20 points)
    try {
      const liquidityVolumeResult = await analyzeLiquidityVolume(
        connection,
        tokenMint,
        poolAddress,
        quoteValue,
        poolCreationTime,
        rpcLimiter
      );
      result.breakdown.liquidity_volume = liquidityVolumeResult;
      result.scores.liquidity_volume = liquidityVolumeResult.score;
      result.all_flags.push(...liquidityVolumeResult.flags);
    } catch (e: any) {
      console.warn(`⚠️ Liquidity/volume scoring failed: ${e?.message || "Unknown"}`);
    }

    // [5] Dev & Deployer Behavior (0–15 points) - consolidated Dev Behavior + Deployer Smart Money
    try {
      let devDeployerScore = 0;
      const devDeployerBreakdown: any = {};

      // Dev Behavior (part of consolidated score)
      try {
        const devBehaviorResult = await analyzeDevBehavior(
          connection,
          tokenMint,
          poolAddress,
          poolCreationTime,
          creatorWallets,
          rpcLimiter
        );
        devDeployerBreakdown.dev_behavior = devBehaviorResult;
        // Only count re-buy and wallet linking (early dumps moved to deployer)
        const rebuyScore = devBehaviorResult.rebuy_activity ? 2 : 0;
        const walletScore = devBehaviorResult.score - devBehaviorResult.early_dumps - (devBehaviorResult.rebuy_activity ? 5 : 0);
        devDeployerScore += Math.max(0, walletScore) + rebuyScore;
        result.all_flags.push(...devBehaviorResult.flags.filter(f => f !== "ALL_CREATORS_DUMPED" && f !== "SOME_CREATORS_DUMPED"));
      } catch (e: any) {
        console.warn(`⚠️ Dev behavior scoring failed: ${e?.message || "Unknown"}`);
      }

      // Deployer Smart Money (includes early dumps from Dev Behavior)
      try {
        if (deployerWallet && poolCreationTime) {
          const deployerSmartMoneyResult = await analyzeDeployerSmartMoney(
            connection,
            {
              tokenMint: tokenMint.toBase58(),
              deployerWallet: deployerWallet,
              launchTimestamp: poolCreationTime,
              earlyTransactions: [], // Would need to fetch from transaction history
              holderSnapshots: undefined,
            },
            rpcLimiter
          );
          devDeployerBreakdown.deployer_smart_money = deployerSmartMoneyResult;
          // Deployer History (5) + Early Dumps (4, from Dev Behavior) + Smart Money (4) + Re-buy (2) = 15
          devDeployerScore += deployerSmartMoneyResult.breakdown.deployerHistoryScore + 
                             deployerSmartMoneyResult.breakdown.smartMoneyScore;
          // Add early dumps penalty (4 points)
          if (deployerSmartMoneyResult.signals.deployerSoldEarly) {
            devDeployerScore -= 4; // Penalty for early dumps
          }
          result.all_flags.push(...deployerSmartMoneyResult.flags);
        }
      } catch (e: any) {
        console.warn(`⚠️ Deployer/smart money scoring failed: ${e?.message || "Unknown"}`);
      }

      result.breakdown.dev_deployer = devDeployerBreakdown;
      result.scores.dev_deployer = Math.max(0, Math.min(15, devDeployerScore));
    } catch (e: any) {
      console.warn(`⚠️ Dev/deployer scoring failed: ${e?.message || "Unknown"}`);
    }

    // [6] Community Quality & Coordination (0–10 points) - includes Social Momentum
    try {
      const communityQualityResult = await scoreCommunityQuality(
        connection,
        tokenMint,
        tokenName,
        tokenSymbol,
        [], // telegramMessages - would need Telegram API
        [], // telegramVoiceEvents - would need Telegram API
        undefined, // twitterMentions - would need Twitter API
        rpcLimiter
      );
      result.breakdown.community_quality = communityQualityResult;
      result.scores.community_quality = communityQualityResult.total;
    } catch (e: any) {
      console.warn(`⚠️ Community quality scoring failed: ${e?.message || "Unknown"}`);
    }

    // [7] Tokenomics & Distribution Fairness (0–8 points, increased from 4)
    try {
      // Get holder distribution from anti-rug result if available
      const top10Percent = result.breakdown.anti_rug?.flags?.top10HolderPercent || 0;
      const devAllocationPercent = result.breakdown.anti_rug?.flags?.devAllocationPercent || 0;
      
      // Get token supply
      let totalSupply = 0;
      let circulatingSupply = 0;
      try {
        const mintInfo = await rpcLimiter?.run(() => 
          connection.getParsedAccountInfo(tokenMint, "confirmed")
        ) || { value: null };
        const parsed: any = mintInfo.value?.data;
        const info = parsed?.parsed?.info;
        if (info?.supply) {
          totalSupply = parseInt(info.supply);
          circulatingSupply = totalSupply; // Simplified: assume all supply is circulating
        }
      } catch (e) {
        // Continue with 0 supply
      }

      const tokenomicsResult = scoreTokenomicsFair({
        tokenMint: tokenMint.toBase58(),
        totalSupply: totalSupply,
        circulatingSupply: circulatingSupply,
        launchTimestamp: poolCreationTime || Math.floor(Date.now() / 1000),
        holderDistribution: {
          top1Percent: 0, // Would need to calculate from holders
          top5Percent: 0, // Would need to calculate from holders
          top10Percent: top10Percent,
          teamPercent: devAllocationPercent, // Use dev allocation as proxy for team
          insiderPercent: 0, // Would need additional data
        },
        lockInfo: undefined, // Would need to fetch from launch info
        airdropInfo: undefined, // Would need to fetch from launch info
      });
      
      result.breakdown.tokenomics = tokenomicsResult;
      result.scores.tokenomics = tokenomicsResult.score;
      result.all_flags.push(...tokenomicsResult.flags);
    } catch (e: any) {
      console.warn(`⚠️ Tokenomics scoring failed: ${e?.message || "Unknown"}`);
    }

    // Calculate total score (max 100 points, consolidated from 122)
    result.total_score = 
      result.scores.anti_rug +
      result.scores.meme_strength +
      result.scores.early_traction +
      result.scores.liquidity_volume +
      result.scores.dev_deployer +
      result.scores.community_quality +
      result.scores.tokenomics;

    // Determine verdict (adjusted for max 100 points)
    if (result.scores.anti_rug < 8) {  // ~40% of 20
      result.verdict = "REJECT";
    } else if (result.total_score < 40) {  // 40% of 100
      result.verdict = "IGNORE";
    } else if (result.total_score < 60) {  // 60% of 100
      result.verdict = "WATCH";
    } else if (result.total_score < 75) {  // 75% of 100
      result.verdict = "SPECULATIVE BUY";
    } else {
      result.verdict = "STRONG BUY";
    }

    // Determine confidence level
    const scoresWithData = [
      result.scores.anti_rug > 0,
      result.scores.meme_strength > 0,
      result.scores.early_traction > 0,
      result.scores.liquidity_volume > 0,
      result.scores.dev_deployer > 0,
      result.scores.community_quality > 0,
      result.scores.tokenomics > 0,
    ].filter(Boolean).length;

    if (scoresWithData >= 4) {
      result.confidence_level = "high";
    } else if (scoresWithData >= 3) {
      result.confidence_level = "medium";
    } else {
      result.confidence_level = "low";
    }

  } catch (error: any) {
    console.error(`❌ Error in gem score engine: ${error?.message || "Unknown error"}`);
    if (error?.stack) console.error(`Stack:`, error.stack);
  }

  return result;
}
