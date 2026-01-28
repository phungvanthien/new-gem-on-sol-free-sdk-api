import { Connection, PublicKey } from "@solana/web3.js";

export interface LiquidityVolumeResult {
  score: number;  // 0–15 (consolidated from 20)
  flags: string[];
  reasoning: string[];
  liquidity_sol: number;
  volume_24h: number;
  buy_sell_ratio: number;
}

/**
 * Analyze liquidity and volume quality for a token
 * Returns score 0-15 (consolidated), flags, and reasoning
 * Note: Volume acceleration is now in Early Traction module
 */
export async function analyzeLiquidityVolume(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  quoteValue: number,  // Current liquidity in SOL
  poolCreationTime: number | null,
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<LiquidityVolumeResult> {
  const result: LiquidityVolumeResult = {
    score: 0,
    flags: [],
    reasoning: [],
    liquidity_sol: 0,
    volume_24h: 0,
    buy_sell_ratio: 0,
  };

  const runRpc = rpcLimiter?.run || ((fn: () => Promise<any>) => fn());

  try {
    // [1] Initial Liquidity Size (0–6 points, reduced from 8)
    const liquidityScore = evaluateLiquiditySize(quoteValue);
    result.liquidity_sol = quoteValue;
    result.score += liquidityScore.score;
    result.reasoning.push(liquidityScore.reason);
    if (liquidityScore.flag) {
      result.flags.push(liquidityScore.flag);
    }

    // [2] Volume Growth (0–5 points, reduced from 6, acceleration moved to Early Traction)
    try {
      const volumeScore = await evaluateVolumeGrowth(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime,
        runRpc
      );
      result.score += volumeScore.score;
      result.volume_24h = volumeScore.estimatedVolume;
      result.reasoning.push(volumeScore.reason);
      if (volumeScore.flag) {
        result.flags.push(volumeScore.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Volume growth check failed: ${e?.message || "Unknown"}`);
    }

    // [3] Buy vs Sell Ratio (0–3 points, reduced from 4)
    try {
      const buySellScore = await evaluateBuySellRatio(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime,
        runRpc
      );
      result.score += buySellScore.score;
      result.buy_sell_ratio = buySellScore.ratio;
      result.reasoning.push(buySellScore.reason);
      if (buySellScore.flag) {
        result.flags.push(buySellScore.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Buy/sell ratio check failed: ${e?.message || "Unknown"}`);
    }

    // [4] Slippage Stability (0–1 point, reduced from 2)
    try {
      const slippageScore = await evaluateSlippageStability(
        connection,
        tokenMint,
        poolAddress,
        quoteValue,
        runRpc
      );
      result.score += slippageScore.score;
      result.reasoning.push(slippageScore.reason);
      if (slippageScore.flag) {
        result.flags.push(slippageScore.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Slippage stability check failed: ${e?.message || "Unknown"}`);
    }

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during liquidity/volume analysis: ${error?.message || "Unknown error"}`);
  }

  return result;
}

/**
 * [1] Evaluate Initial Liquidity Size (0–6 points, reduced from 8)
 */
function evaluateLiquiditySize(liquiditySol: number): { score: number; reason: string; flag?: string } {
  let score = 0;
  let reason = "";
  let flag: string | undefined;

  if (liquiditySol < 5) {
    score = 0;
    reason = `❌ Liquidity: ${liquiditySol.toFixed(2)} SOL (very low, high risk)`;
    flag = "VERY_LOW_LIQUIDITY";
  } else if (liquiditySol < 10) {
    score = 1;
    reason = `⚠️ Liquidity: ${liquiditySol.toFixed(2)} SOL (low)`;
    flag = "LOW_LIQUIDITY";
  } else if (liquiditySol < 25) {
    score = 3;
    reason = `⚠️ Liquidity: ${liquiditySol.toFixed(2)} SOL (moderate)`;
  } else if (liquiditySol < 50) {
    score = 5;
    reason = `✅ Liquidity: ${liquiditySol.toFixed(2)} SOL (good)`;
  } else {
    score = 6;
    reason = `✅ Liquidity: ${liquiditySol.toFixed(2)} SOL (excellent)`;
  }

  return { score, reason, flag };
}

/**
 * [2] Evaluate Volume Growth (0–5 points, reduced from 6, acceleration moved to Early Traction)
 */
async function evaluateVolumeGrowth(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; estimatedVolume: number; flag?: string }> {
  if (!poolCreationTime) {
    return { score: 0, reason: "⚠️ Pool creation time unknown", estimatedVolume: 0 };
  }

  try {
    const now = Math.floor(Date.now() / 1000);
    const poolAge = now - poolCreationTime;
    const poolAgeHours = poolAge / 3600;

    // Estimate volume based on token accounts and pool age
    // In production, you'd query actual DEX volume data
    const tokenAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );
    
    // Rough estimate: assume each holder represents some trading activity
    const estimatedVolume = tokenAccounts.value.length * 0.5; // Placeholder calculation
    const volumePerHour = estimatedVolume / Math.max(poolAgeHours, 0.1);

    let score = 0;
    let reason = "";
    let flag: string | undefined;

    if (volumePerHour < 1) {
      score = 0;
      reason = `❌ Volume growth: ${volumePerHour.toFixed(2)} estimated volume/hour (very low)`;
      flag = "VERY_LOW_VOLUME";
    } else if (volumePerHour < 5) {
      score = 1;
      reason = `⚠️ Volume growth: ${volumePerHour.toFixed(2)} estimated volume/hour (low)`;
    } else if (volumePerHour < 15) {
      score = 3;
      reason = `✅ Volume growth: ${volumePerHour.toFixed(2)} estimated volume/hour (moderate)`;
    } else {
      score = 5;
      reason = `✅ Volume growth: ${volumePerHour.toFixed(2)} estimated volume/hour (strong)`;
    }

    return { score, reason, estimatedVolume, flag };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error evaluating volume: ${e?.message || "Unknown"}`, estimatedVolume: 0 };
  }
}

/**
 * [3] Evaluate Buy vs Sell Ratio (0–4 points)
 */
async function evaluateBuySellRatio(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; ratio: number; flag?: string }> {
  // In production, this would analyze actual buy vs sell transactions
  // For now, we'll use a simplified approach based on holder growth
  
  try {
    if (!poolCreationTime) {
      return { score: 0, reason: "⚠️ Pool creation time unknown", ratio: 0 };
    }

    const now = Math.floor(Date.now() / 1000);
    const poolAge = now - poolCreationTime;
    
    // Get current holder count as proxy for buy activity
    const tokenAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );
    
    const holderCount = tokenAccounts.value.length;
    const holdersPerHour = holderCount / (poolAge / 3600);

    // Estimate buy/sell ratio (simplified)
    // More holders = more buys (simplified assumption)
    let ratio = 1.0; // Default neutral
    if (holdersPerHour > 10) {
      ratio = 1.5; // More buys
    } else if (holdersPerHour < 2) {
      ratio = 0.5; // More sells
    }

    let score = 0;
    let reason = "";
    let flag: string | undefined;

    if (ratio < 0.7) {
      score = 0;
      reason = `❌ Buy/sell ratio: ${ratio.toFixed(2)} (more sells than buys)`;
      flag = "MORE_SELLS_THAN_BUYS";
    } else if (ratio < 0.9) {
      score = 0;
      reason = `⚠️ Buy/sell ratio: ${ratio.toFixed(2)} (slightly negative)`;
    } else if (ratio < 1.2) {
      score = 1;
      reason = `⚠️ Buy/sell ratio: ${ratio.toFixed(2)} (neutral)`;
    } else if (ratio < 1.5) {
      score = 2;
      reason = `✅ Buy/sell ratio: ${ratio.toFixed(2)} (positive)`;
    } else {
      score = 3;
      reason = `✅ Buy/sell ratio: ${ratio.toFixed(2)} (strong buying pressure)`;
    }

    return { score, reason, ratio, flag };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error evaluating buy/sell ratio: ${e?.message || "Unknown"}`, ratio: 0 };
  }
}

/**
 * [4] Evaluate Slippage Stability (0–1 point, reduced from 2)
 */
async function evaluateSlippageStability(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  liquiditySol: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; flag?: string }> {
  // Slippage is inversely related to liquidity
  // Higher liquidity = lower slippage
  
  let score = 0;
  let reason = "";
  let flag: string | undefined;

  if (liquiditySol < 5) {
    score = 0;
    reason = `❌ Slippage: Very high (liquidity too low)`;
    flag = "HIGH_SLIPPAGE";
  } else if (liquiditySol < 10) {
    score = 0;
    reason = `⚠️ Slippage: High (low liquidity)`;
  } else {
    score = 1;
    reason = `✅ Slippage: Acceptable (adequate liquidity)`;
  }

  return { score, reason, flag };
}
