export interface TokenomicsInput {
  tokenMint: string;
  totalSupply: number;
  circulatingSupply: number;
  launchTimestamp: number;
  holderDistribution: {
    top1Percent: number;
    top5Percent: number;
    top10Percent: number;
    teamPercent?: number;
    insiderPercent?: number;
  };
  lockInfo?: {
    lockedPercent: number;
    unlockTimestamp?: number;
  };
  airdropInfo?: {
    airdropPercent: number;
    recipientCount: number;
  };
}

export interface TokenomicsScoreResult {
  score: number;  // 0–8 (increased from 4, consolidated Dev Allocation + Top 10 from Anti-Rug)
  breakdown: {
    supplyDistributionScore: number;  // 0–4 (increased from 2, includes Dev Allocation + Top 10)
    lockAndVestingScore: number;     // 0–2 (increased from 1)
    airdropFairnessScore: number;     // 0–2 (increased from 1)
  };
  signals: {
    teamSupplyPercent: number;
    top10HolderPercent: number;
    lockedSupplyPercent: number;
    daysToUnlock?: number;
    airdropRecipientCount?: number;
  };
  flags: string[];
  reasoning: string[];
}

/**
 * Score tokenomics and distribution fairness
 * Returns score 0-8 (increased), breakdown, signals, flags, and reasoning
 * Note: Now includes Dev Allocation and Top 10 Concentration (consolidated from Anti-Rug)
 */
export function scoreTokenomicsFair(input: TokenomicsInput): TokenomicsScoreResult {
  const result: TokenomicsScoreResult = {
    score: 0,
    breakdown: {
      supplyDistributionScore: 0,
      lockAndVestingScore: 0,
      airdropFairnessScore: 0,
    },
    signals: {
      teamSupplyPercent: 0,
      top10HolderPercent: input.holderDistribution.top10Percent || 0,
      lockedSupplyPercent: input.lockInfo?.lockedPercent || 0,
      daysToUnlock: undefined,
      airdropRecipientCount: input.airdropInfo?.recipientCount,
    },
    flags: [],
    reasoning: [],
  };

  try {
    // Calculate team + insider supply percent
    const teamPercent = input.holderDistribution.teamPercent || 0;
    const insiderPercent = input.holderDistribution.insiderPercent || 0;
    const teamInsiderPercent = teamPercent + insiderPercent;
    result.signals.teamSupplyPercent = teamInsiderPercent;

    // Hard fail checks
    if (teamInsiderPercent >= 70) {
      result.flags.push("TEAM_INSIDER_TOO_HIGH_70_PERCENT");
      result.reasoning.push(`❌ Hard fail: Team/insider supply ≥70% (${teamInsiderPercent.toFixed(2)}%)`);
      return result; // Score = 0
    }

    if (teamInsiderPercent >= 0.9) {
      result.flags.push("TEAM_INSIDER_90_PERCENT_CONTROL");
      result.reasoning.push(`❌ Hard fail: 90% supply controlled by insiders (${teamInsiderPercent.toFixed(2)}%)`);
      return result; // Score = 0
    }

    // [1] Supply Distribution Score (0–4 points, increased from 2, includes Dev Allocation + Top 10)
    const supplyDistScore = evaluateSupplyDistribution(
      teamInsiderPercent,
      input.holderDistribution.top10Percent || 0
    );
    result.breakdown.supplyDistributionScore = supplyDistScore.score;
    result.reasoning.push(...supplyDistScore.reasons);
    result.flags.push(...supplyDistScore.flags);

    // [2] Lock and Vesting Score (0–2 points, increased from 1)
    const lockScore = evaluateLockAndVesting(
      input.lockInfo,
      input.launchTimestamp
    );
    result.breakdown.lockAndVestingScore = lockScore.score;
    result.signals.lockedSupplyPercent = input.lockInfo?.lockedPercent || 0;
    result.signals.daysToUnlock = lockScore.daysToUnlock;
    result.reasoning.push(...lockScore.reasons);
    result.flags.push(...lockScore.flags);

    // [3] Airdrop Fairness Score (0–2 points, increased from 1)
    const airdropScore = evaluateAirdropFairness(input.airdropInfo);
    result.breakdown.airdropFairnessScore = airdropScore.score;
    result.reasoning.push(...airdropScore.reasons);
    result.flags.push(...airdropScore.flags);

    // Calculate total score (clamped 0-8)
    result.score = Math.max(0, Math.min(8,
      result.breakdown.supplyDistributionScore +
      result.breakdown.lockAndVestingScore +
      result.breakdown.airdropFairnessScore
    ));

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during tokenomics analysis: ${error?.message || "Unknown error"}`);
  }

  return result;
}

/**
 * [1] Evaluate Supply Distribution (0–4 points, increased from 2, includes Dev Allocation + Top 10)
 */
function evaluateSupplyDistribution(
  teamInsiderPercent: number,
  top10Percent: number
): { score: number; reasons: string[]; flags: string[] } {
  let score = 0;
  const reasons: string[] = [];
  const flags: string[] = [];

  // Check team + insider concentration (consolidated from Anti-Rug Dev Allocation)
  let devScore = 0;
  if (teamInsiderPercent <= 5) {
    devScore = 2;
    reasons.push(`✅ Dev/team allocation: ${teamInsiderPercent.toFixed(2)}% ≤5% (excellent)`);
  } else if (teamInsiderPercent <= 8) {
    devScore = 1;
    reasons.push(`⚠️ Dev/team allocation: ${teamInsiderPercent.toFixed(2)}% ≤8% (moderate)`);
  } else if (teamInsiderPercent >= 15) {
    reasons.push(`❌ Dev/team allocation: ${teamInsiderPercent.toFixed(2)}% ≥15% (red flag)`);
    flags.push("DEV_TOO_MUCH_SUPPLY");
  } else {
    reasons.push(`❌ Dev/team allocation: ${teamInsiderPercent.toFixed(2)}% >8% (too high)`);
  }

  // Check top 10 concentration (consolidated from Anti-Rug Top 10)
  let top10Score = 0;
  if (top10Percent < 30) {
    top10Score = 2;
    reasons.push(`✅ Top 10 holders: ${top10Percent.toFixed(2)}% <30% (excellent)`);
  } else if (top10Percent <= 35) {
    top10Score = 1;
    reasons.push(`⚠️ Top 10 holders: ${top10Percent.toFixed(2)}% 30-35% (moderate)`);
  } else if (top10Percent >= 40) {
    reasons.push(`❌ Top 10 holders: ${top10Percent.toFixed(2)}% ≥40% (red flag)`);
    flags.push("TOP10_TOO_CONCENTRATED");
  } else {
    reasons.push(`❌ Top 10 holders: ${top10Percent.toFixed(2)}% >35% (too concentrated)`);
  }

  score = devScore + top10Score;

  return { score, reasons, flags };
}

/**
 * [2] Evaluate Lock and Vesting (0–2 points, increased from 1)
 */
function evaluateLockAndVesting(
  lockInfo: TokenomicsInput['lockInfo'],
  launchTimestamp: number
): { score: number; reasons: string[]; flags: string[]; daysToUnlock?: number } {
  let score = 0;
  const reasons: string[] = [];
  const flags: string[] = [];
  let daysToUnlock: number | undefined;

  if (!lockInfo || lockInfo.lockedPercent === 0) {
    score = 0;
    reasons.push(`❌ Lock and vesting: No lock detected`);
    flags.push("NO_LOCK");
    return { score, reasons, flags };
  }

  // Calculate days to unlock
  if (lockInfo.unlockTimestamp) {
    const now = Math.floor(Date.now() / 1000);
    daysToUnlock = (lockInfo.unlockTimestamp - now) / 86400;
  } else {
    // If no unlock timestamp, assume locked for a long time
    daysToUnlock = 999;
  }

  // Check lock criteria (scoring increased)
  if (lockInfo.lockedPercent >= 10 && daysToUnlock >= 30) {
    if (lockInfo.lockedPercent >= 20 && daysToUnlock >= 90) {
      score = 2;
      reasons.push(`✅ Lock and vesting: Locked ${lockInfo.lockedPercent.toFixed(2)}% for ${daysToUnlock.toFixed(0)} days - Excellent`);
    } else {
      score = 1;
      reasons.push(`✅ Lock and vesting: Locked ${lockInfo.lockedPercent.toFixed(2)}% for ${daysToUnlock.toFixed(0)} days - Good`);
    }
  } else if (daysToUnlock < 7) {
    score = 0;
    reasons.push(`❌ Lock and vesting: Unlock within 7 days (${daysToUnlock.toFixed(0)} days) - Too early`);
    flags.push("UNLOCK_TOO_EARLY");
  } else {
    score = 0;
    if (lockInfo.lockedPercent < 10) {
      reasons.push(`❌ Lock and vesting: Locked supply too low (${lockInfo.lockedPercent.toFixed(2)}% < 10%)`);
    }
    if (daysToUnlock < 30) {
      reasons.push(`❌ Lock and vesting: Unlock too soon (${daysToUnlock.toFixed(0)} days < 30 days)`);
    }
  }

  return { score, reasons, flags, daysToUnlock };
}

/**
 * [3] Evaluate Airdrop Fairness (0–2 points, increased from 1)
 */
function evaluateAirdropFairness(
  airdropInfo: TokenomicsInput['airdropInfo']
): { score: number; reasons: string[]; flags: string[] } {
  let score = 0;
  const reasons: string[] = [];
  const flags: string[] = [];

  if (!airdropInfo || airdropInfo.airdropPercent === 0) {
    score = 0;
    reasons.push(`⚠️ Airdrop fairness: No airdrop detected`);
    flags.push("NO_AIRDROP");
    return { score, reasons, flags };
  }

  // Check airdrop criteria (scoring increased)
  if (airdropInfo.airdropPercent >= 5 && airdropInfo.recipientCount >= 500) {
    if (airdropInfo.airdropPercent >= 10 && airdropInfo.recipientCount >= 1000) {
      score = 2;
      reasons.push(`✅ Airdrop fairness: ${airdropInfo.airdropPercent.toFixed(2)}% to ${airdropInfo.recipientCount} wallets - Excellent distribution`);
    } else {
      score = 1;
      reasons.push(`✅ Airdrop fairness: ${airdropInfo.airdropPercent.toFixed(2)}% to ${airdropInfo.recipientCount} wallets - Fair distribution`);
    }
  } else {
    score = 0;
    if (airdropInfo.airdropPercent < 5) {
      reasons.push(`❌ Airdrop fairness: Airdrop too small (${airdropInfo.airdropPercent.toFixed(2)}% < 5%)`);
    }
    if (airdropInfo.recipientCount < 500) {
      reasons.push(`❌ Airdrop fairness: Too few recipients (${airdropInfo.recipientCount} < 500 wallets) - Concentrated`);
      flags.push("AIRDROP_TOO_CONCENTRATED");
    }
  }

  return { score, reasons, flags };
}
