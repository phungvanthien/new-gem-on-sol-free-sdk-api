import { Connection, PublicKey } from "@solana/web3.js";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

export interface SocialMomentumResult {
  score: number;  // 0–18
  breakdown: {
    telegram_growth: number;        // 0–6
    message_velocity: number;       // 0–4
    unique_sender_ratio: number;    // 0–3
    holder_acceleration: number;    // 0–3
    chat_tx_correlation: number;    // 0–2
  };
  flags: string[];
  verdict: "dead" | "artificial" | "organic_early" | "strong_social_momentum";
  reasoning: string[];
}

/**
 * Analyze social momentum velocity for early-stage tokens (0-6 hours after launch)
 * Returns score 0-18, breakdown, flags, and verdict
 */
export async function analyzeSocialMomentum(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<SocialMomentumResult> {
  const result: SocialMomentumResult = {
    score: 0,
    breakdown: {
      telegram_growth: 0,
      message_velocity: 0,
      unique_sender_ratio: 0,
      holder_acceleration: 0,
      chat_tx_correlation: 0,
    },
    flags: [],
    verdict: "dead",
    reasoning: [],
  };

  const runRpc = rpcLimiter?.run || ((fn: () => Promise<any>) => fn());

  if (!poolCreationTime) {
    result.reasoning.push("⚠️ Pool creation time unknown - cannot calculate momentum");
    return result;
  }

  const now = Math.floor(Date.now() / 1000);
  const poolAge = now - poolCreationTime;
  const poolAgeHours = poolAge / 3600;

  // Only analyze if pool is less than 6 hours old
  if (poolAgeHours > 6) {
    result.reasoning.push(`⚠️ Pool age: ${poolAgeHours.toFixed(1)}h (beyond 6h window)`);
    return result;
  }

  try {
    // [1] Telegram Member Growth Rate (0–6 points)
    try {
      const telegramGrowth = await checkTelegramMemberGrowth(
        poolCreationTime,
        poolAge
      );
      result.breakdown.telegram_growth = telegramGrowth.score;
      result.reasoning.push(telegramGrowth.reason);
      if (telegramGrowth.flag) {
        result.flags.push(telegramGrowth.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Telegram growth check failed: ${e?.message || "Unknown"}`);
    }

    // [2] Message Velocity (0–4 points)
    try {
      const messageVelocity = await checkMessageVelocity(
        poolCreationTime,
        poolAge
      );
      result.breakdown.message_velocity = messageVelocity.score;
      result.reasoning.push(messageVelocity.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Message velocity check failed: ${e?.message || "Unknown"}`);
    }

    // [3] Unique Sender Ratio (Anti-bot) (0–3 points)
    try {
      const uniqueSenderRatio = await checkUniqueSenderRatio(
        poolCreationTime,
        poolAge
      );
      result.breakdown.unique_sender_ratio = uniqueSenderRatio.score;
      result.reasoning.push(uniqueSenderRatio.reason);
      if (uniqueSenderRatio.flag) {
        result.flags.push(uniqueSenderRatio.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Unique sender ratio check failed: ${e?.message || "Unknown"}`);
    }

    // [4] On-chain Holder Acceleration (0–3 points)
    try {
      const holderAcceleration = await checkHolderAcceleration(
        connection,
        tokenMint,
        poolCreationTime,
        poolAge,
        runRpc
      );
      result.breakdown.holder_acceleration = holderAcceleration.score;
      result.reasoning.push(holderAcceleration.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Holder acceleration check failed: ${e?.message || "Unknown"}`);
    }

    // [5] Chat ↔ Transaction Correlation (0–2 points)
    try {
      const chatTxCorrelation = await checkChatTransactionCorrelation(
        connection,
        tokenMint,
        poolCreationTime,
        poolAge,
        runRpc
      );
      result.breakdown.chat_tx_correlation = chatTxCorrelation.score;
      result.reasoning.push(chatTxCorrelation.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Chat-TX correlation check failed: ${e?.message || "Unknown"}`);
    }

    // Calculate total score
    result.score = 
      result.breakdown.telegram_growth +
      result.breakdown.message_velocity +
      result.breakdown.unique_sender_ratio +
      result.breakdown.holder_acceleration +
      result.breakdown.chat_tx_correlation;

    // Determine verdict
    if (result.score < 6) {
      result.verdict = "dead";
    } else if (result.score < 11) {
      result.verdict = "artificial";
    } else if (result.score < 15) {
      result.verdict = "organic_early";
    } else {
      result.verdict = "strong_social_momentum";
    }

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during analysis: ${error?.message || "Unknown error"}`);
  }

  return result;
}

/**
 * [1] Check Telegram Member Growth Rate
 * Note: This is a placeholder - in production, you'd scrape Telegram or use available APIs
 */
async function checkTelegramMemberGrowth(
  poolCreationTime: number,
  poolAge: number
): Promise<{ score: number; reason: string; flag?: string }> {
  // Since we don't have Telegram API access, we'll return a conservative score
  // In production, this would scrape Telegram group info or use available data sources
  
  // For now, return 0 with explanation
  return {
    score: 0,
    reason: "⚠️ Telegram member growth: Not available (requires Telegram API/scraping)",
  };
}

/**
 * [2] Check Message Velocity
 * Note: This is a placeholder - in production, you'd scrape Telegram or use available APIs
 */
async function checkMessageVelocity(
  poolCreationTime: number,
  poolAge: number
): Promise<{ score: number; reason: string }> {
  // Since we don't have Telegram API access, we'll return a conservative score
  // In production, this would scrape Telegram message counts
  
  return {
    score: 0,
    reason: "⚠️ Message velocity: Not available (requires Telegram API/scraping)",
  };
}

/**
 * [3] Check Unique Sender Ratio (Anti-bot)
 * Note: This is a placeholder - in production, you'd scrape Telegram or use available APIs
 */
async function checkUniqueSenderRatio(
  poolCreationTime: number,
  poolAge: number
): Promise<{ score: number; reason: string; flag?: string }> {
  // Since we don't have Telegram API access, we'll return a conservative score
  // In production, this would analyze Telegram unique senders vs total messages
  
  return {
    score: 0,
    reason: "⚠️ Unique sender ratio: Not available (requires Telegram API/scraping)",
  };
}

/**
 * [4] Check On-chain Holder Acceleration
 */
async function checkHolderAcceleration(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  poolAge: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string }> {
  try {
    // Get current holder count
    const currentHolders = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );
    const currentCount = currentHolders.value.length;

    // Estimate holder growth per hour
    // In a real implementation, we'd track holder count at t0 and t1
    // For now, we'll estimate based on current count and pool age
    const holdersPerHour = (currentCount / (poolAge / 3600));

    let score = 0;
    let reason = "";

    if (holdersPerHour < 10) {
      score = 0;
      reason = `❌ Holder acceleration: ${holdersPerHour.toFixed(1)} new holders/hour (low)`;
    } else if (holdersPerHour < 30) {
      score = 1;
      reason = `⚠️ Holder acceleration: ${holdersPerHour.toFixed(1)} new holders/hour (moderate)`;
    } else if (holdersPerHour < 60) {
      score = 2;
      reason = `✅ Holder acceleration: ${holdersPerHour.toFixed(1)} new holders/hour (good)`;
    } else {
      score = 3;
      reason = `✅ Holder acceleration: ${holdersPerHour.toFixed(1)} new holders/hour (excellent)`;
    }

    return { score, reason };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error checking holder acceleration: ${e?.message || "Unknown"}` };
  }
}

/**
 * [5] Check Chat ↔ Transaction Correlation
 * Note: This is a simplified check - in production, you'd correlate Telegram activity with on-chain transactions
 */
async function checkChatTransactionCorrelation(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  poolAge: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string }> {
  try {
    // Get recent transaction activity
    // In production, we'd analyze transaction timestamps and correlate with Telegram message timestamps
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

    // Estimate transaction activity
    // In a real implementation, we'd query actual transaction history and correlate with Telegram spikes
    const estimatedTxPerMin = tokenAccounts.length / (poolAge / 60);

    // Since we don't have Telegram data, we'll use a conservative approach
    // If there's significant transaction activity, assume weak correlation
    let score = 0;
    let reason = "";

    if (estimatedTxPerMin > 5) {
      // High transaction activity suggests some correlation might exist
      score = 1;
      reason = `⚠️ Chat-TX correlation: Weak correlation detected (high TX activity, but Telegram data unavailable)`;
    } else {
      score = 0;
      reason = `❌ Chat-TX correlation: Not available (requires Telegram activity data for correlation)`;
    }

    return { score, reason };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error checking chat-TX correlation: ${e?.message || "Unknown"}` };
  }
}
