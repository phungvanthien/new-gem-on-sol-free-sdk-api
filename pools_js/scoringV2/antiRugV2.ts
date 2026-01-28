import { Connection, PublicKey } from "@solana/web3.js";

type AntiRugStatus = "HIGH_RISK" | "EARLY" | "GOOD" | "CONFIRMED";

export interface AntiRugBreakdown {
  mintAuthority: number;
  freezeAuthority: number;
  lpSecurity: number;
  deployerHistory: number;
  liquiditySanity: number;
}

export interface AntiRugV2Result {
  score: number; // 0-23
  breakdown: AntiRugBreakdown;
  status: AntiRugStatus;
  notes: string[];
  flags: string[];
}

const TRUSTED_PROGRAMS = new Set([
  "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1",
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1",
  "LanMV9sAd7wArD7SEpX8DjwhWjXmq5zBbfKxTok2mwb",
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P",
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  "MoonCVVNZFSYkNXP6bxHLPL6QQJiMagDL3qcqUQTrG",
  "HEAVENoP2qxoeF8DjT1GHEnu49U5mJYkdeC8BAX2o",
]);

function classifyScore(score: number): AntiRugStatus {
  if (score >= 20) return "CONFIRMED";
  if (score >= 16) return "GOOD";
  if (score >= 10) return "EARLY";
  return "HIGH_RISK";
}

function clamp(value: number, max: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(value, max));
}

async function fetchDexScreener(tokenMint: string) {
  try {
    const url = `https://api.dexscreener.com/latest/dex/tokens/${tokenMint}`;
    const res = await fetch(url, { headers: { "Accept": "application/json" } });
    if (!res.ok) return null;
    const data = await res.json();
    return data;
  } catch {
    return null;
  }
}

async function fetchBirdeye(tokenMint: string) {
  try {
    const url = `https://public-api.birdeye.so/v1/token/price?address=${tokenMint}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    return data;
  } catch {
    return null;
  }
}

function analyzeLiquidity(pair: any): { score: number; notes: string[] } {
  const notes: string[] = [];
  if (!pair) return { score: 0, notes };
  const liquidityUsd = pair.liquidity?.usd ?? 0;
  const priceChange = parseFloat(pair.priceChange ?? pair.priceChange24h ?? "0");
  if (liquidityUsd >= 3000 && Math.abs(priceChange) <= 5) {
    notes.push(`✅ Liquidity healthy: $${liquidityUsd.toFixed(0)}, Δ${priceChange.toFixed(2)}%`);
    return { score: 2, notes };
  }
  notes.push(`⚠️ Liquidity ${liquidityUsd ? `$${liquidityUsd.toFixed(0)}` : "N/A"}, Δ${priceChange.toFixed(2)}%`);
  return { score: 0, notes };
}

function interpretLpStatus(pair: any): { score: number; notes: string[]; flag?: string } {
  const notes: string[] = [];
  if (!pair) {
    notes.push("⚠️ DexScreener pair missing");
    return { score: 0, notes, flag: "LP_UNKNOWN" };
  }
  const status = (pair.lpStatus || "").toLowerCase();
  const liquidity = pair.liquidity?.usd ?? 0;
  if (status.includes("burned") || status.includes("destroyed")) {
    notes.push("✅ LP marked as burned on DexScreener");
    return { score: 6, notes };
  }
  if (status.includes("locked") || status.includes("vesting")) {
    notes.push("✅ LP marked as locked on DexScreener");
    return { score: 4, notes };
  }
  if (pair.lpLockedUntil) {
    notes.push("✅ LP has lock timer on DexScreener");
    return { score: 4, notes };
  }
  if (pair.isLpBurned) {
    notes.push("✅ DexScreener reports burned LP");
    return { score: 6, notes };
  }
  if (pair.lp?.burned) {
    notes.push("✅ DexScreener LP burn flag");
    return { score: 6, notes };
  }
  notes.push(`⚠️ LP status uncertain (liquidity $${liquidity ? liquidity.toFixed(0) : "0"})`);
  return { score: 0, notes, flag: "LP_NOT_VERIFIED" };
}

async function inspectMintInfo(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ mintAuthority: string | null; freezeAuthority: string | null }> {
  const info = await runRpc(() => connection.getParsedAccountInfo(tokenMint, "confirmed"));
  const parsed = info.value?.data?.parsed;
  const mintAuthority = parsed?.info?.mintAuthority ?? null;
  const freezeAuthority = parsed?.info?.freezeAuthority ?? null;
  return { mintAuthority, freezeAuthority };
}

async function evaluatemAuthorityScore(authority: string | null): Promise<{ score: number; note: string; flag?: string }> {
  if (!authority) {
    return { score: 6, note: "✅ Mint authority revoked" };
  }
  if (TRUSTED_PROGRAMS.has(authority)) {
    return { score: 3, note: "✅ Mint authority set to trusted program" };
  }
  return { score: 0, note: "⚠️ Mint authority on wallet", flag: "MINT_AUTHORITY_ACTIVE" };
}

async function evaluateFreezeScore(authority: string | null): Promise<{ score: number; note: string; flag?: string }> {
  if (!authority) {
    return { score: 5, note: "✅ Freeze authority revoked" };
  }
  if (TRUSTED_PROGRAMS.has(authority)) {
    return { score: 2, note: "✅ Freeze authority is trusted program" };
  }
  return { score: 0, note: "⚠️ Freeze authority on wallet", flag: "FREEZE_AUTHORITY_ACTIVE" };
}

async function evaluateDeployerRisk(
  connection: Connection,
  deployer: string,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; note: string }> {
  try {
    const pk = new PublicKey(deployer);
    const history = await runRpc(() => connection.getSignaturesForAddress(pk, { limit: 20 }, "confirmed"));
    if (!history || history.length === 0) {
      return { score: 2, note: "⚠️ Deployer new / insufficient history" };
    }
    if (history.some((h) => h.err)) {
      return { score: 0, note: "❌ Deployer has failed/expensive txs" };
    }
    if (history.length <= 3) {
      return { score: 2, note: "⚠️ Deployer has limited history" };
    }
    return { score: 4, note: "✅ Deployer has clean history" };
  } catch {
    return { score: 2, note: "⚠️ Unable to inspect deployer history" };
  }
}

function determineStatus(total: number): AntiRugStatus {
  if (total >= 20) return "CONFIRMED";
  if (total >= 16) return "GOOD";
  if (total >= 10) return "EARLY";
  return "HIGH_RISK";
}

export async function analyzeAntiRugV2(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<AntiRugV2Result> {
  const notes: string[] = [];
  const flags: string[] = [];
  const breakdown: AntiRugBreakdown = {
    mintAuthority: 0,
    freezeAuthority: 0,
    lpSecurity: 0,
    deployerHistory: 0,
    liquiditySanity: 0,
  };

  try {
    const { mintAuthority, freezeAuthority } = await inspectMintInfo(connection, tokenMint, runRpc);

    const mintRes = await evaluatemAuthorityScore(mintAuthority);
    breakdown.mintAuthority = clamp(mintRes.score, 6);
    notes.push(mintRes.note);
    if (mintRes.flag) flags.push(mintRes.flag);

    const freezeRes = await evaluateFreezeScore(freezeAuthority);
    breakdown.freezeAuthority = clamp(freezeRes.score, 5);
    notes.push(freezeRes.note);
    if (freezeRes.flag) flags.push(freezeRes.flag);

    const dexData = await fetchDexScreener(tokenMint.toBase58());
    const bestPair = dexData?.pairs?.[0] ?? null;
    const lpRes = interpretLpStatus(bestPair);
    breakdown.lpSecurity = clamp(lpRes.score, 6);
    notes.push(...lpRes.notes);
    if (lpRes.flag) flags.push(lpRes.flag);

    const deployer = mintAuthority || freezeAuthority || null;
    if (deployer) {
      const deployerRes = await evaluateDeployerRisk(connection, deployer, runRpc);
      breakdown.deployerHistory = clamp(deployerRes.score, 4);
      notes.push(deployerRes.note);
    } else {
      notes.push("⚠️ Unable to identify deployer wallet");
    }

    const liquidityRes = analyzeLiquidity(bestPair);
    breakdown.liquiditySanity = clamp(liquidityRes.score, 2);
    notes.push(...liquidityRes.notes);

    if (!bestPair) {
      flags.push("DEXSCREENER_MISSING");
    }
  } catch (error: any) {
    notes.push(`⚠️ Anti-rug analysis failed: ${error?.message || "Unknown"}`);
  }

  const totalScore =
    breakdown.mintAuthority +
    breakdown.freezeAuthority +
    breakdown.lpSecurity +
    breakdown.deployerHistory +
    breakdown.liquiditySanity;

  const status = determineStatus(totalScore);

  if (status === "HIGH_RISK") flags.push("HARD_AVOID");
  else if (status === "EARLY") flags.push("NO_SMART_MONEY");

  return {
    score: totalScore,
    breakdown,
    status,
    notes,
    flags,
  };
}

type RugCheckResult = {
  score: number;
  risks: Array<{ name: string; level: string; description?: string }>;
  lpBurned: boolean;
  lpLocked: boolean;
  mintAuthoritySafe: boolean;
  freezeAuthoritySafe: boolean;
  topHolderPct: number;
  mutableMeta: boolean;
  hasDanger: boolean;
  hardScamFlags: string[];
};

export async function fetchRugCheck(mint: string): Promise<RugCheckResult | null> {
  if (process.env.RUGCHECK_ENABLED === "0") return null;
  const delayMs = parseInt(process.env.RUGCHECK_DELAY_MS || "15000", 10);
  const timeoutMs = parseInt(process.env.RUGCHECK_TIMEOUT_MS || "5000", 10);
  if (delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  try {
    const url = `https://api.rugcheck.xyz/v1/tokens/${mint}/report`;
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const data = await res.json();
    const risks = Array.isArray(data.risks) ? data.risks : [];
    const hasDanger = risks.some((r: any) => String(r.level).toLowerCase() === "danger");
    const riskNames = risks.map((r: any) => String(r.name || "").toLowerCase());
    const hardScamFlags: string[] = [];
    if (riskNames.some((n) => n.includes("honeypot"))) hardScamFlags.push("HONEYPOT");
    if (riskNames.some((n) => n.includes("fake lp"))) hardScamFlags.push("FAKE_LP");
    if (riskNames.some((n) => n.includes("transfer blocked"))) hardScamFlags.push("TRANSFER_BLOCKED");
    if (riskNames.some((n) => n.includes("blacklisted"))) hardScamFlags.push("BLACKLISTED_PROGRAM");
    const mintAuthoritySafe = !risks.some(
      (r: any) => r.name === "Mint Authority" && String(r.level).toLowerCase() === "danger"
    );
    const freezeAuthoritySafe = !risks.some(
      (r: any) => r.name === "Freeze Authority" && String(r.level).toLowerCase() === "danger"
    );
    return {
      score: data.score ?? 0,
      risks,
      lpBurned: data?.lp?.burned ?? false,
      lpLocked: data?.lp?.locked ?? false,
      mintAuthoritySafe,
      freezeAuthoritySafe,
      topHolderPct: data?.topHolders?.[0]?.percentage ?? 0,
      mutableMeta: data?.tokenMeta?.mutable ?? false,
      hasDanger,
      hardScamFlags,
    };
  } catch {
    return null;
  }
}

/**
 * [1] Check LP Burned or Locked (10 points)
 */
async function checkLPStatus(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  let score = 0;
  const notes: string[] = [];

  try {
    // Check if LP token supply is 0 (burned)
    // This is a simplified check - in production, you'd check the actual LP token mint
    if (poolAddress) {
      try {
        const poolInfo = await runRpc(() => connection.getAccountInfo(poolAddress, 'confirmed'));
        if (poolInfo) {
          // Check if LP tokens are burned (total supply = 0)
          // This requires checking the LP token mint, which varies by DEX
          // For now, we'll use a heuristic: if pool exists and is active, assume LP is not burned
          // In production, integrate with Bags API: GET /state/launch-info?token=<mint>
          notes.push('⚠️ LP status: Could not verify (requires launch-info API)');
          score = 5; // Partial credit for having pool
        }
      } catch (e) {
        notes.push('❌ LP status: Pool not found or inaccessible');
        return { score: 0, notes, flag: 'LP_NOT_VERIFIED' };
      }
    } else {
      notes.push('⚠️ LP status: Pool address not available');
      score = 0;
    }

    // In production, use Bags API:
    // const launchInfo = await bagsAPI.getLaunchInfo(tokenMint);
    // if (launchInfo.lpBurned) {
    //   score = 10;
    //   notes.push('✅ LP tokens burned');
    // } else if (launchInfo.lpLocked) {
    //   score = 8;
    //   notes.push('✅ LP tokens locked');
    // } else {
    //   score = 0;
    //   notes.push('❌ LP tokens not burned or locked');
    //   flag = 'LP_NOT_BURNED';
    // }

  } catch (error: any) {
    notes.push(`⚠️ LP check failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}

/**
 * [2] Check Mint Authority (5 points)
 */
async function checkMintAuthority(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  let score = 0;
  const notes: string[] = [];

  try {
    const mintInfo = await runRpc(() => 
      connection.getParsedAccountInfo(tokenMint, 'confirmed')
    );

    if (mintInfo.value?.data && typeof mintInfo.value.data === 'object' && 'parsed' in mintInfo.value.data) {
      const parsed: any = mintInfo.value.data;
      const mintAuthority = parsed.parsed?.info?.mintAuthority;

      if (!mintAuthority || mintAuthority === null) {
        score = 5;
        notes.push('✅ Mint authority revoked');
      } else {
        score = 0;
        notes.push('❌ Mint authority still active');
        return { score, notes, flag: 'MINT_AUTHORITY_ACTIVE' };
      }
    } else {
      notes.push('⚠️ Could not parse mint info');
    }

  } catch (error: any) {
    notes.push(`⚠️ Mint authority check failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}

/**
 * [3] Check Freeze Authority (5 points)
 */
async function checkFreezeAuthority(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  let score = 0;
  const notes: string[] = [];

  try {
    const mintInfo = await runRpc(() => 
      connection.getParsedAccountInfo(tokenMint, 'confirmed')
    );

    if (mintInfo.value?.data && typeof mintInfo.value.data === 'object' && 'parsed' in mintInfo.value.data) {
      const parsed: any = mintInfo.value.data;
      const freezeAuthority = parsed.parsed?.info?.freezeAuthority;

      if (!freezeAuthority || freezeAuthority === null) {
        score = 5;
        notes.push('✅ Freeze authority revoked');
      } else {
        score = 0;
        notes.push('❌ Freeze authority still active');
        return { score, notes, flag: 'FREEZE_AUTHORITY_ACTIVE' };
      }
    } else {
      notes.push('⚠️ Could not parse mint info');
    }

  } catch (error: any) {
    notes.push(`⚠️ Freeze authority check failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}

/**
 * [4] Check Dev Wallet Allocation (3 points)
 */
async function checkDevAllocation(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  let score = 0;
  const notes: string[] = [];

  try {
    // Get top holders
    const largestAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, 'confirmed')
    );

    if (largestAccounts.value.length > 0) {
      const totalSupply = await runRpc(() =>
        connection.getTokenSupply(tokenMint, 'confirmed')
      );

      const totalSupplyAmount = totalSupply.value.uiAmount || 1;
      
      // Estimate dev allocation from top holder (heuristic)
      // In production, use Bags API to get actual creator wallets
      const topHolder = largestAccounts.value[0];
      const topHolderAmount = topHolder.uiAmount || 0;
      const devAllocationPercent = (topHolderAmount / totalSupplyAmount) * 100;

      if (devAllocationPercent <= 5) {
        score = 3;
        notes.push(`✅ Dev allocation: ${devAllocationPercent.toFixed(2)}% (excellent)`);
      } else if (devAllocationPercent <= 8) {
        score = 2;
        notes.push(`⚠️ Dev allocation: ${devAllocationPercent.toFixed(2)}% (acceptable)`);
      } else if (devAllocationPercent <= 15) {
        score = 1;
        notes.push(`⚠️ Dev allocation: ${devAllocationPercent.toFixed(2)}% (high)`);
      } else {
        score = 0;
        notes.push(`❌ Dev allocation: ${devAllocationPercent.toFixed(2)}% (too high)`);
        return { score, notes, flag: 'DEV_ALLOCATION_TOO_HIGH' };
      }
    } else {
      notes.push('⚠️ Could not fetch holder data');
    }

  } catch (error: any) {
    notes.push(`⚠️ Dev allocation check failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}

/**
 * [5] Check Top 10 Holders Concentration (2 points)
 */
async function checkTop10Concentration(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  let score = 0;
  const notes: string[] = [];

  try {
    const largestAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, 'confirmed')
    );

    if (largestAccounts.value.length >= 10) {
      const totalSupply = await runRpc(() =>
        connection.getTokenSupply(tokenMint, 'confirmed')
      );

      const totalSupplyAmount = totalSupply.value.uiAmount || 1;
      const top10Amount = largestAccounts.value
        .slice(0, 10)
        .reduce((sum, acc) => sum + (acc.uiAmount || 0), 0);
      
      const top10Percent = (top10Amount / totalSupplyAmount) * 100;

      if (top10Percent < 30) {
        score = 2;
        notes.push(`✅ Top 10 concentration: ${top10Percent.toFixed(2)}% (excellent)`);
      } else if (top10Percent < 35) {
        score = 1;
        notes.push(`⚠️ Top 10 concentration: ${top10Percent.toFixed(2)}% (acceptable)`);
      } else {
        score = 0;
        notes.push(`❌ Top 10 concentration: ${top10Percent.toFixed(2)}% (too high)`);
        return { score, notes, flag: 'TOP10_CONCENTRATION_HIGH' };
      }
    } else {
      notes.push('⚠️ Less than 10 holders (token too new)');
    }

  } catch (error: any) {
    notes.push(`⚠️ Top 10 concentration check failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}
