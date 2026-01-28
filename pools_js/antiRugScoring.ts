import { Connection, PublicKey } from "@solana/web3.js";

export interface AntiRugResult {
  score: number;              // 0–25
  safe: boolean;              // false if any critical red flag
  flags: {
    lpBurned: boolean;
    mintAuthorityRevoked: boolean;
    freezeAuthorityRevoked: boolean;
    devAllocationPercent: number;
    top10HolderPercent: number;
  };
  redFlags: string[];         // e.g. ["LP_NOT_BURNED", "DEV_TOO_MUCH_SUPPLY"]
  reasoning: string[];        // short human-readable explanations
}

const BURN_ADDRESS = new PublicKey("11111111111111111111111111111111");
const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

/**
 * Analyze token for basic safety / anti-rug scoring
 * Returns score 0-20 (consolidated), safety status, flags, and reasoning
 * Note: Dev Allocation and Top 10 Concentration are now only red flags (scored in Tokenomics)
 */
export async function analyzeAntiRug(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  tokenSupply: number,
  poolCreationTime: number | null,
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<AntiRugResult> {
  const result: AntiRugResult = {
    score: 0,
    safe: true,
    flags: {
      lpBurned: false,
      mintAuthorityRevoked: false,
      freezeAuthorityRevoked: false,
      devAllocationPercent: 0,
      top10HolderPercent: 0,
    },
    redFlags: [],
    reasoning: [],
  };

  const runRpc = rpcLimiter?.run || ((fn: () => Promise<any>) => fn());
  let lpScore = 0;
  let mintScore = 0;
  let freezeScore = 0;
  let mutableScore = 0;
  let devScore = 0;
  let top10Score = 0;
  let rugMetaMutable: boolean | null = null;
  let rugTopHolderPct: number | null = null;

  try {
    // [0] RugCheck API (fast hard-scam filter + metadata hints)
    let rug: RugCheckResult | null = null;
    try {
      rug = await fetchRugCheck(tokenMint.toBase58());
      if (rug?.hasDanger) {
        const hardFlags = rug.hardScamFlags;
        if (hardFlags.length > 0) {
          result.safe = false;
          result.score = 0;
          result.redFlags.push(...hardFlags);
          result.reasoning.push("❌ Hard scam detected via RugCheck");
          return result;
        }
      }
      if (rug) {
        rugMetaMutable = rug.mutableMeta;
        rugTopHolderPct = rug.topHolderPct;
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ RugCheck failed: ${e?.message || "Unknown"}`);
    }

    // [1] LP Status (0–6)
    try {
      let lpStatus: "burned" | "locked" | "unknown" | "unverified" = "unknown";
      if (rug) {
        if (rug.lpBurned) lpStatus = "burned";
        else if (rug.lpLocked) lpStatus = "locked";
        else lpStatus = "unknown";
      } else {
        const lpCheck = await Promise.race([
          checkLPBurnStatus(connection, tokenMint, poolAddress, runRpc),
          new Promise<{ burned: boolean; reason: string }>((_, reject) =>
            setTimeout(() => reject(new Error("LP check timeout")), 3000)
          ),
        ]);
        lpStatus = lpCheck.burned ? "burned" : "unknown";
      }

      if (lpStatus === "burned") {
        lpScore = 6;
        result.flags.lpBurned = true;
        result.reasoning.push("✅ LP burned");
      } else if (lpStatus === "locked") {
        lpScore = 5;
        result.reasoning.push("✅ LP locked");
      } else if (lpStatus === "unknown") {
        lpScore = 2;
        result.redFlags.push("LP_NOT_VERIFIED");
        result.reasoning.push("⚠️ LP status unknown");
      } else {
        lpScore = 0;
        result.redFlags.push("LP_NOT_BURNED");
        result.reasoning.push("❌ LP not burned/locked");
      }
      result.score += lpScore;
    } catch (e: any) {
      result.reasoning.push(`⚠️ LP check failed: ${e?.message || "Unknown"}`);
    }

    // [2] Mint Authority (0–4)
    try {
      const mintAuthCheck = await Promise.race([
        checkMintAuthority(connection, tokenMint, runRpc),
        new Promise<{ revoked: boolean; reason: string }>((_, reject) => 
          setTimeout(() => reject(new Error('Mint auth check timeout')), 2000)
        )
      ]);
      result.flags.mintAuthorityRevoked = mintAuthCheck.revoked;
      if (mintAuthCheck.revoked) {
        mintScore = 4;
        result.reasoning.push("✅ Mint authority revoked");
      } else {
        result.redFlags.push("MINT_AUTHORITY_ACTIVE");
        mintScore = 1;
        result.reasoning.push("⚠️ Mint authority active");
      }
      result.score += mintScore;
    } catch (e: any) {
      result.reasoning.push(`⚠️ Mint auth check failed: ${e?.message || "Unknown"}`);
    }

    // [3] Freeze Authority (0–3)
    try {
      const freezeAuthCheck = await Promise.race([
        checkFreezeAuthority(connection, tokenMint, runRpc),
        new Promise<{ revoked: boolean; reason: string }>((_, reject) => 
          setTimeout(() => reject(new Error('Freeze auth check timeout')), 2000)
        )
      ]);
      result.flags.freezeAuthorityRevoked = freezeAuthCheck.revoked;
      if (freezeAuthCheck.revoked) {
        freezeScore = 3;
        result.reasoning.push("✅ Freeze authority revoked");
      } else {
        result.redFlags.push("FREEZE_AUTHORITY_ACTIVE");
        freezeScore = 1;
        result.reasoning.push("⚠️ Freeze authority active");
      }
      result.score += freezeScore;
    } catch (e: any) {
      result.reasoning.push(`⚠️ Freeze auth check failed: ${e?.message || "Unknown"}`);
    }

    // [4] Mutable Metadata (0–2) from RugCheck if available
    if (rugMetaMutable !== null) {
      if (!rugMetaMutable) {
        mutableScore = 2;
        result.reasoning.push("✅ Immutable metadata");
      } else {
        result.redFlags.push("MUTABLE_METADATA");
        result.reasoning.push("⚠️ Mutable metadata");
      }
      result.score += mutableScore;
    }

    // [5] Dev Wallet Allocation (0–6)
    try {
      const devAllocation = await Promise.race([
        checkDevAllocation(connection, tokenMint, tokenSupply, poolAddress, runRpc),
        new Promise<{ percent: number; devWallet: string | null; reason: string }>((_, reject) => 
          setTimeout(() => reject(new Error('Dev allocation check timeout')), 3000)
        )
      ]);
      result.flags.devAllocationPercent = devAllocation.percent;
      if (devAllocation.percent <= 2) devScore = 6;
      else if (devAllocation.percent <= 5) devScore = 4;
      else if (devAllocation.percent <= 10) devScore = 2;
      else devScore = 0;
      if (devAllocation.percent > 10) result.redFlags.push("DEV_TOO_MUCH_SUPPLY");
      result.reasoning.push(`📊 Dev allocation: ${devAllocation.percent.toFixed(2)}% (score ${devScore}/6)`);
      result.score += devScore;
    } catch (e: any) {
      result.reasoning.push(`⚠️ Dev allocation check failed: ${e?.message || "Unknown"}`);
    }

    // [6] Top Holders (exclude dev) (0–4)
    try {
      const top10Concentration = await Promise.race([
        checkTop10Concentration(connection, tokenMint, tokenSupply, runRpc),
        new Promise<{ percent: number; reason: string }>((_, reject) => 
          setTimeout(() => reject(new Error('Top 10 check timeout')), 3000)
        )
      ]);
      const top10 = rugTopHolderPct !== null ? rugTopHolderPct : top10Concentration.percent;
      result.flags.top10HolderPercent = top10;
      const top10ExDev = Math.max(0, top10 - (result.flags.devAllocationPercent || 0));
      if (top10ExDev <= 25) top10Score = 4;
      else if (top10ExDev <= 35) top10Score = 2;
      else top10Score = 0;
      if (top10ExDev > 35) result.redFlags.push("TOP10_TOO_CONCENTRATED");
      result.reasoning.push(`📊 Top holders excl dev: ${top10ExDev.toFixed(2)}% (score ${top10Score}/4)`);
      result.score += top10Score;
    } catch (e: any) {
      result.reasoning.push(`⚠️ Top 10 check failed: ${e?.message || "Unknown"}`);
    }

    // Mark as unsafe if any critical red flag exists
    result.safe = result.redFlags.length === 0;

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during analysis: ${error?.message || "Unknown error"}`);
    // Don't mark as unsafe due to errors, but reduce score
    result.score = Math.max(0, result.score - 5);
  }

  // Time-weighted anti-rug (early pools are riskier)
  if (poolCreationTime) {
    const ageMinutes = Math.floor((Date.now() / 1000 - poolCreationTime) / 60);
    let multiplier = 1;
    if (ageMinutes < 10) multiplier = 0.8;
    else if (ageMinutes < 30) multiplier = 0.9;
    if (multiplier < 1) {
      const original = result.score;
      result.score = Math.max(0, Math.round(result.score * multiplier));
      result.reasoning.push(`⏱️ Early multiplier x${multiplier} (age ${ageMinutes}m): ${original} → ${result.score}`);
    }
  }

  return result;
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

async function fetchRugCheck(mint: string): Promise<RugCheckResult | null> {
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
 * [1] Check if LP tokens are burned
 * For Raydium pools, we check if LP mint supply is 0 or owned by burn address
 */
async function checkLPBurnStatus(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ burned: boolean; reason: string }> {
  try {
    if (!poolAddress) {
      return { burned: false, reason: "Pool address not available" };
    }

    // For Raydium pools, LP mint is stored at specific offset in pool account
    // Raydium pool structure: LP mint is at offset 43-75 (32 bytes PublicKey)
    try {
      const poolAccount = await runRpc(() => connection.getAccountInfo(poolAddress!));
      if (!poolAccount) {
        return { burned: false, reason: "Pool account not found" };
      }

      // Extract LP mint from pool account (Raydium specific)
      // Offset 43-75 contains the LP mint PublicKey
      if (poolAccount.data.length >= 75) {
        const lpMintBytes = poolAccount.data.slice(43, 75);
        const lpMint = new PublicKey(lpMintBytes);
        
        // Check LP mint supply
        try {
          const lpSupply = await runRpc(() => connection.getTokenSupply(lpMint, "confirmed"));
          if (lpSupply.value.uiAmount === 0) {
            return { burned: true, reason: "LP token supply is 0" };
          }
          
          // Check if LP tokens are owned by burn address
          const lpTokenAccounts = await runRpc(() =>
            connection.getTokenLargestAccounts(lpMint, "confirmed")
          );
          
          if (lpTokenAccounts.value.length > 0) {
            const topLPHolder = lpTokenAccounts.value[0];
            if (topLPHolder.address.equals(BURN_ADDRESS)) {
              return { burned: true, reason: "LP tokens owned by burn address" };
            }
          }
          
          return { burned: false, reason: `LP supply: ${lpSupply.value.uiAmount}, not burned` };
        } catch (e: any) {
          // LP mint might not exist or be invalid
          return { burned: false, reason: `Could not check LP mint: ${e?.message}` };
        }
      }
    } catch (e: any) {
      return { burned: false, reason: `Error parsing pool: ${e?.message}` };
    }

    // Fallback: conservative approach - assume not burned if we can't verify
    return { burned: false, reason: "Could not verify LP burn status" };
  } catch (error: any) {
    return { burned: false, reason: `Error checking LP: ${error?.message}` };
  }
}

/**
 * [2] Check if mint authority is revoked
 */
async function checkMintAuthority(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ revoked: boolean; reason: string }> {
  try {
    const mintInfo = await runRpc(() => connection.getParsedAccountInfo(tokenMint));
    if (!mintInfo.value) {
      return { revoked: false, reason: "Mint account not found" };
    }

    const parsed = mintInfo.value.data;
    if (typeof parsed === "object" && "parsed" in parsed) {
      const mintData = (parsed as any).parsed?.info;
      if (mintData) {
        const mintAuthority = mintData.mintAuthority;
        const isRevoked = mintAuthority === null;
        return {
          revoked: isRevoked,
          reason: isRevoked ? "Mint authority is null" : `Mint authority: ${mintAuthority}`,
        };
      }
    }

    return { revoked: false, reason: "Could not parse mint account data" };
  } catch (error: any) {
    return { revoked: false, reason: `Error: ${error?.message}` };
  }
}

/**
 * [3] Check if freeze authority is revoked
 */
async function checkFreezeAuthority(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ revoked: boolean; reason: string }> {
  try {
    const mintInfo = await runRpc(() => connection.getParsedAccountInfo(tokenMint));
    if (!mintInfo.value) {
      return { revoked: false, reason: "Mint account not found" };
    }

    const parsed = mintInfo.value.data;
    if (typeof parsed === "object" && "parsed" in parsed) {
      const mintData = (parsed as any).parsed?.info;
      if (mintData) {
        const freezeAuthority = mintData.freezeAuthority;
        const isRevoked = freezeAuthority === null;
        return {
          revoked: isRevoked,
          reason: isRevoked ? "Freeze authority is null" : `Freeze authority: ${freezeAuthority}`,
        };
      }
    }

    return { revoked: false, reason: "Could not parse mint account data" };
  } catch (error: any) {
    return { revoked: false, reason: `Error: ${error?.message}` };
  }
}

/**
 * [4] Check developer wallet allocation percentage
 */
async function checkDevAllocation(
  connection: Connection,
  tokenMint: PublicKey,
  tokenSupply: number,
  poolAddress: PublicKey | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ percent: number; devWallet: string | null; reason: string }> {
  try {
    // Get top holders to identify potential dev wallet
    const topHolders = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );

    if (topHolders.value.length === 0) {
      return { percent: 0, devWallet: null, reason: "No holders found" };
    }

    // Heuristic: Dev wallet is likely:
    // 1. One of the top holders
    // 2. Or the wallet that created the pool (if we can determine it)
    
    // For now, we'll check the top holder as potential dev wallet
    // In production, you'd want to cross-reference with:
    // - Token creator from metadata
    // - First liquidity provider
    // - First signer of mint transaction
    
    const topHolder = topHolders.value[0];
    const topHolderBalance = topHolder.uiAmount || 0;
    const devAllocationPercent = tokenSupply > 0 ? (topHolderBalance / tokenSupply) * 100 : 0;

    return {
      percent: devAllocationPercent,
      devWallet: topHolder.address.toBase58(),
      reason: `Top holder has ${devAllocationPercent.toFixed(2)}%`,
    };
  } catch (error: any) {
    return { percent: 0, devWallet: null, reason: `Error: ${error?.message}` };
  }
}

/**
 * [5] Check top 10 holder concentration
 */
async function checkTop10Concentration(
  connection: Connection,
  tokenMint: PublicKey,
  tokenSupply: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ percent: number; reason: string }> {
  try {
    const topHolders = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );

    if (topHolders.value.length === 0 || tokenSupply === 0) {
      return { percent: 0, reason: "No holders or zero supply" };
    }

    const top10 = topHolders.value.slice(0, 10);
    const top10Total = top10.reduce((sum, holder) => sum + (holder.uiAmount || 0), 0);
    const top10Percent = (top10Total / tokenSupply) * 100;

    return {
      percent: top10Percent,
      reason: `Top 10 holders control ${top10Percent.toFixed(2)}%`,
    };
  } catch (error: any) {
    return { percent: 0, reason: `Error: ${error?.message}` };
  }
}

/**
 * [6] Check holder distribution (consolidated metric)
 */
async function checkHolderDistribution(
  connection: Connection,
  tokenMint: PublicKey,
  tokenSupply: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; flag?: string }> {
  try {
    const topHolders = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );

    if (topHolders.value.length === 0 || tokenSupply === 0) {
      return { score: 0, reason: "⚠️ No holders or zero supply" };
    }

    // Check distribution across top holders
    const top5 = topHolders.value.slice(0, 5);
    const top10 = topHolders.value.slice(0, 10);
    const top5Total = top5.reduce((sum, holder) => sum + (holder.uiAmount || 0), 0);
    const top10Total = top10.reduce((sum, holder) => sum + (holder.uiAmount || 0), 0);
    const top5Percent = (top5Total / tokenSupply) * 100;
    const top10Percent = (top10Total / tokenSupply) * 100;

    let score = 0;
    let reason = "";
    let flag: string | undefined;

    // Good distribution: top 5 < 25%, top 10 < 40%
    if (top5Percent < 25 && top10Percent < 40) {
      score = 4;
      reason = `✅ Holder distribution: Top 5 ${top5Percent.toFixed(1)}%, Top 10 ${top10Percent.toFixed(1)}% (well distributed)`;
    } else if (top5Percent < 35 && top10Percent < 50) {
      score = 2;
      reason = `⚠️ Holder distribution: Top 5 ${top5Percent.toFixed(1)}%, Top 10 ${top10Percent.toFixed(1)}% (moderate)`;
    } else {
      score = 0;
      reason = `❌ Holder distribution: Top 5 ${top5Percent.toFixed(1)}%, Top 10 ${top10Percent.toFixed(1)}% (too concentrated)`;
      flag = "POOR_HOLDER_DISTRIBUTION";
    }

    return { score, reason, flag };
  } catch (error: any) {
    return { score: 0, reason: `⚠️ Error checking holder distribution: ${error?.message}` };
  }
}
