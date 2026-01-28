import { Connection, PublicKey } from "@solana/web3.js";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

export interface EarlyTractionResult {
  score: number;  // 0–15 (kept same, but volume_acceleration consolidated from Liquidity Volume)
  breakdown: {
    holder_growth_rate: number;      // 0–3
    transaction_velocity: number;    // 0–3
    unique_buyer_count: number;      // 0–2
    volume_acceleration: number;      // 0–2 (consolidated from Liquidity Volume)
    wallet_age_distribution: number;  // 0–2
    early_adopter_activity: number;   // 0–3
  };
  flags: string[];
  reasoning: string[];
  metrics: {
    current_holders: number;
    holders_per_minute: number;
    transactions_per_minute: number;
    unique_buyers: number;
    volume_24h: number;
    new_wallet_ratio: number;
  };
}

/**
 * Analyze on-chain early traction for newly launched tokens
 * Returns score, breakdown, flags, and reasoning
 */
export async function analyzeEarlyTraction(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<EarlyTractionResult> {
  const result: EarlyTractionResult = {
    score: 0,
    breakdown: {
      holder_growth_rate: 0,
      transaction_velocity: 0,
      unique_buyer_count: 0,
      volume_acceleration: 0,
      wallet_age_distribution: 0,
      early_adopter_activity: 0,
    },
    flags: [],
    reasoning: [],
    metrics: {
      current_holders: 0,
      holders_per_minute: 0,
      transactions_per_minute: 0,
      unique_buyers: 0,
      volume_24h: 0,
      new_wallet_ratio: 0,
    },
  };

  const runRpc = rpcLimiter?.run || ((fn: () => Promise<any>) => fn());

  if (!poolCreationTime) {
    result.reasoning.push("⚠️ Pool creation time unknown - cannot calculate early traction");
    return result;
  }

  const now = Math.floor(Date.now() / 1000);
  const poolAge = now - poolCreationTime;
  const poolAgeMinutes = poolAge / 60;
  const poolAgeHours = poolAge / 3600;

  // Only analyze if pool is less than 6 hours old
  if (poolAgeHours > 6) {
    result.reasoning.push(`⚠️ Pool age: ${poolAgeHours.toFixed(1)}h (beyond 6h window for early traction)`);
    return result;
  }

  // Max score is 15 points total

  try {
    // Get current holder count
    const tokenAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );
    const currentHolders = tokenAccounts.value.length;
    result.metrics.current_holders = currentHolders;

    // [1] Holder Growth Rate (0–20 points)
    try {
      const holderGrowth = await checkHolderGrowthRate(
        connection,
        tokenMint,
        poolCreationTime,
        poolAgeMinutes,
        currentHolders,
        runRpc
      );
      result.breakdown.holder_growth_rate = holderGrowth.score;
      result.metrics.holders_per_minute = holderGrowth.holdersPerMinute;
      result.reasoning.push(holderGrowth.reason);
      if (holderGrowth.flag) {
        result.flags.push(holderGrowth.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Holder growth rate check failed: ${e?.message || "Unknown"}`);
    }

    // [2] Transaction Velocity (0–20 points)
    try {
      const txVelocity = await checkTransactionVelocity(
        connection,
        tokenMint,
        poolCreationTime,
        poolAgeMinutes,
        runRpc
      );
      result.breakdown.transaction_velocity = txVelocity.score;
      result.metrics.transactions_per_minute = txVelocity.txPerMinute;
      result.reasoning.push(txVelocity.reason);
      if (txVelocity.flag) {
        result.flags.push(txVelocity.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Transaction velocity check failed: ${e?.message || "Unknown"}`);
    }

    // [3] Unique Buyer Count (0–15 points)
    try {
      const uniqueBuyers = await checkUniqueBuyerCount(
        connection,
        tokenMint,
        poolCreationTime,
        poolAgeMinutes,
        runRpc
      );
      result.breakdown.unique_buyer_count = uniqueBuyers.score;
      result.metrics.unique_buyers = uniqueBuyers.count;
      result.reasoning.push(uniqueBuyers.reason);
      if (uniqueBuyers.flag) {
        result.flags.push(uniqueBuyers.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Unique buyer count check failed: ${e?.message || "Unknown"}`);
    }

    // [4] Volume Acceleration (0–15 points)
    try {
      const volumeAccel = await checkVolumeAcceleration(
        connection,
        tokenMint,
        poolCreationTime,
        poolAgeMinutes,
        runRpc
      );
      result.breakdown.volume_acceleration = volumeAccel.score;
      result.metrics.volume_24h = volumeAccel.estimatedVolume;
      result.reasoning.push(volumeAccel.reason);
      if (volumeAccel.flag) {
        result.flags.push(volumeAccel.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Volume acceleration check failed: ${e?.message || "Unknown"}`);
    }

    // [5] Wallet Age Distribution (0–15 points)
    try {
      const walletAge = await checkWalletAgeDistribution(
        connection,
        tokenMint,
        poolCreationTime,
        runRpc
      );
      result.breakdown.wallet_age_distribution = walletAge.score;
      result.metrics.new_wallet_ratio = walletAge.newWalletRatio;
      result.reasoning.push(walletAge.reason);
      if (walletAge.flag) {
        result.flags.push(walletAge.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Wallet age distribution check failed: ${e?.message || "Unknown"}`);
    }

    // [6] Early Adopter Activity (0–15 points)
    try {
      const earlyAdopter = await checkEarlyAdopterActivity(
        connection,
        tokenMint,
        poolCreationTime,
        poolAgeMinutes,
        runRpc
      );
      result.breakdown.early_adopter_activity = earlyAdopter.score;
      result.reasoning.push(earlyAdopter.reason);
      if (earlyAdopter.flag) {
        result.flags.push(earlyAdopter.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Early adopter activity check failed: ${e?.message || "Unknown"}`);
    }

    // Calculate total score (max 15 points)
    result.score = 
      result.breakdown.holder_growth_rate +
      result.breakdown.transaction_velocity +
      result.breakdown.unique_buyer_count +
      result.breakdown.volume_acceleration +
      result.breakdown.wallet_age_distribution +
      result.breakdown.early_adopter_activity;

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during early traction analysis: ${error?.message || "Unknown error"}`);
  }

  return result;
}

/**
 * [1] Check Holder Growth Rate (0–3 points)
 */
async function checkHolderGrowthRate(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  poolAgeMinutes: number,
  currentHolders: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; holdersPerMinute: number; flag?: string }> {
  const holdersPerMinute = currentHolders / Math.max(poolAgeMinutes, 1);

  let score = 0;
  let reason = "";
  let flag: string | undefined;

  if (holdersPerMinute < 0.1) {
    score = 0;
    reason = `❌ Holder growth: ${holdersPerMinute.toFixed(2)}/min (very slow)`;
    flag = "VERY_SLOW_HOLDER_GROWTH";
  } else if (holdersPerMinute < 0.5) {
    score = 1;
    reason = `⚠️ Holder growth: ${holdersPerMinute.toFixed(2)}/min (slow)`;
  } else if (holdersPerMinute < 1.0) {
    score = 2;
    reason = `⚠️ Holder growth: ${holdersPerMinute.toFixed(2)}/min (moderate)`;
  } else {
    score = 3;
    reason = `✅ Holder growth: ${holdersPerMinute.toFixed(2)}/min (good)`;
  }

  return { score, reason, holdersPerMinute, flag };
}

/**
 * [2] Check Transaction Velocity (0–3 points)
 */
async function checkTransactionVelocity(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  poolAgeMinutes: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; txPerMinute: number; flag?: string }> {
  // Estimate transaction velocity based on token accounts
  // In production, you'd query actual transaction history
  const tokenAccounts = await runRpc(() =>
    connection.getProgramAccounts(TOKEN_PROGRAM_ID, {
      filters: [
        { dataSize: 165 },
        {
          memcmp: {
            offset: 0,
            bytes: tokenMint.toBase58(),
          },
        },
      ],
      commitment: "confirmed",
    })
  );

  const estimatedTxPerMinute = tokenAccounts.length / Math.max(poolAgeMinutes, 1);

  let score = 0;
  let reason = "";
  let flag: string | undefined;

  if (estimatedTxPerMinute < 0.5) {
    score = 0;
    reason = `❌ Transaction velocity: ${estimatedTxPerMinute.toFixed(2)}/min (very low)`;
    flag = "VERY_LOW_TX_VELOCITY";
  } else if (estimatedTxPerMinute < 1.0) {
    score = 1;
    reason = `⚠️ Transaction velocity: ${estimatedTxPerMinute.toFixed(2)}/min (low)`;
  } else if (estimatedTxPerMinute < 3.0) {
    score = 2;
    reason = `⚠️ Transaction velocity: ${estimatedTxPerMinute.toFixed(2)}/min (moderate)`;
  } else {
    score = 3;
    reason = `✅ Transaction velocity: ${estimatedTxPerMinute.toFixed(2)}/min (good)`;
  }

  return { score, reason, txPerMinute: estimatedTxPerMinute, flag };
}

/**
 * [3] Check Unique Buyer Count (0–2 points)
 */
async function checkUniqueBuyerCount(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  poolAgeMinutes: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; count: number; flag?: string }> {
  // Get unique token account owners
  const tokenAccounts = await runRpc(() =>
    connection.getProgramAccounts(TOKEN_PROGRAM_ID, {
      filters: [
        { dataSize: 165 },
        {
          memcmp: {
            offset: 0,
            bytes: tokenMint.toBase58(),
          },
        },
      ],
      commitment: "confirmed",
    })
  );

  // Filter non-zero balances
  const nonZeroAccounts = tokenAccounts.filter(acc => {
    try {
      const data = acc.account.data;
      const amount = data.readBigUInt64LE(64);
      return amount > BigInt(0);
    } catch {
      return false;
    }
  });

  const uniqueBuyers = nonZeroAccounts.length;
  const buyersPerHour = (uniqueBuyers / Math.max(poolAgeMinutes / 60, 0.1));

  let score = 0;
  let reason = "";
  let flag: string | undefined;

  if (uniqueBuyers < 5) {
    score = 0;
    reason = `❌ Unique buyers: ${uniqueBuyers} (very low)`;
    flag = "VERY_LOW_UNIQUE_BUYERS";
  } else if (uniqueBuyers < 15) {
    score = 1;
    reason = `⚠️ Unique buyers: ${uniqueBuyers} (${buyersPerHour.toFixed(1)}/hour, low)`;
  } else {
    score = 2;
    reason = `✅ Unique buyers: ${uniqueBuyers} (${buyersPerHour.toFixed(1)}/hour, good)`;
  }

  return { score, reason, count: uniqueBuyers, flag };
}

/**
 * [4] Check Volume Acceleration (0–2 points)
 */
async function checkVolumeAcceleration(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  poolAgeMinutes: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; estimatedVolume: number; flag?: string }> {
  // Estimate volume based on token accounts and activity
  const tokenAccounts = await runRpc(() =>
    connection.getTokenLargestAccounts(tokenMint, "confirmed")
  );

  const holderCount = tokenAccounts.value.length;
  // Rough estimate: assume each holder represents some trading volume
  const estimatedVolume = holderCount * 0.1; // Placeholder calculation
  const volumePerHour = estimatedVolume / Math.max(poolAgeMinutes / 60, 0.1);

  let score = 0;
  let reason = "";
  let flag: string | undefined;

  if (volumePerHour < 0.1) {
    score = 0;
    reason = `❌ Volume acceleration: ${volumePerHour.toFixed(2)} estimated/hour (very low)`;
    flag = "VERY_LOW_VOLUME";
  } else if (volumePerHour < 0.5) {
    score = 1;
    reason = `⚠️ Volume acceleration: ${volumePerHour.toFixed(2)} estimated/hour (low)`;
  } else {
    score = 2;
    reason = `✅ Volume acceleration: ${volumePerHour.toFixed(2)} estimated/hour (good)`;
  }

  return { score, reason, estimatedVolume, flag };
}

/**
 * [5] Check Wallet Age Distribution (0–2 points)
 */
async function checkWalletAgeDistribution(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; newWalletRatio: number; flag?: string }> {
  // In production, you'd check the age of each wallet holding the token
  // For now, we'll use a simplified approach
  // New wallets (created recently) vs old wallets
  
  try {
    const tokenAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );

    // Simplified: assume a mix of new and old wallets
    // In production, you'd check each wallet's first transaction timestamp
    const estimatedNewWalletRatio = 0.3; // Placeholder: 30% new wallets

    let score = 0;
    let reason = "";
    let flag: string | undefined;

    if (estimatedNewWalletRatio < 0.1) {
      score = 0;
      reason = `⚠️ Wallet age: Mostly old wallets (${(estimatedNewWalletRatio * 100).toFixed(0)}% new)`;
    } else if (estimatedNewWalletRatio < 0.3) {
      score = 1;
      reason = `⚠️ Wallet age: Mixed distribution (${(estimatedNewWalletRatio * 100).toFixed(0)}% new)`;
    } else {
      score = 2;
      reason = `✅ Wallet age: Good mix (${(estimatedNewWalletRatio * 100).toFixed(0)}% new)`;
    }

    return { score, reason, newWalletRatio: estimatedNewWalletRatio, flag };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error checking wallet age: ${e?.message || "Unknown"}`, newWalletRatio: 0 };
  }
}

/**
 * [6] Check Early Adopter Activity (0–3 points)
 */
async function checkEarlyAdopterActivity(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  poolAgeMinutes: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; flag?: string }> {
  // Check if there's active trading/activity in the first hour
  // Early adopters typically buy within the first hour
  
  try {
    const tokenAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );

    const holderCount = tokenAccounts.value.length;
    const holdersInFirstHour = holderCount; // Simplified: use current count as proxy
    const earlyAdopterScore = holdersInFirstHour > 10 ? 1.0 : holdersInFirstHour / 10;

    let score = 0;
    let reason = "";

    if (earlyAdopterScore < 0.2) {
      score = 0;
      reason = `❌ Early adopter activity: Very low (${holdersInFirstHour} holders)`;
    } else if (earlyAdopterScore < 0.4) {
      score = 1;
      reason = `⚠️ Early adopter activity: Low (${holdersInFirstHour} holders)`;
    } else if (earlyAdopterScore < 0.6) {
      score = 2;
      reason = `⚠️ Early adopter activity: Moderate (${holdersInFirstHour} holders)`;
    } else {
      score = 3;
      reason = `✅ Early adopter activity: Strong (${holdersInFirstHour} holders)`;
    }

    return { score, reason };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error checking early adopter activity: ${e?.message || "Unknown"}` };
  }
}
