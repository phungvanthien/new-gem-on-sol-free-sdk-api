import { Connection, PublicKey } from "@solana/web3.js";

export interface DevBehaviorResult {
  score: number;  // 0–17
  flags: string[];
  reasoning: string[];
  dev_wallet?: string;
  early_dumps: number;
  rebuy_activity: boolean;
}

/**
 * Analyze developer and wallet behavior post-launch
 * Returns score 0-17, flags, and reasoning
 */
export async function analyzeDevBehavior(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  creatorWallets: string[],  // Known creator/dev wallets
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<DevBehaviorResult> {
  const result: DevBehaviorResult = {
    score: 0,
    flags: [],
    reasoning: [],
    early_dumps: 0,
    rebuy_activity: false,
  };

  const runRpc = rpcLimiter?.run || ((fn: () => Promise<any>) => fn());

  if (!poolCreationTime) {
    result.reasoning.push("⚠️ Pool creation time unknown - cannot analyze dev behavior");
    return result;
  }

  try {
    // [1] Early Dumps Detection (0–6 points)
    try {
      const dumpScore = await checkEarlyDumps(
        connection,
        tokenMint,
        creatorWallets,
        poolCreationTime,
        runRpc
      );
      result.score += dumpScore.score;
      result.early_dumps = dumpScore.dumpCount;
      result.reasoning.push(dumpScore.reason);
      if (dumpScore.flag) {
        result.flags.push(dumpScore.flag);
      }
      if (dumpScore.devWallet) {
        result.dev_wallet = dumpScore.devWallet;
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Early dumps check failed: ${e?.message || "Unknown"}`);
    }

    // [2] Re-buy Behavior (0–5 points)
    try {
      const rebuyScore = await checkRebuyBehavior(
        connection,
        tokenMint,
        creatorWallets,
        poolCreationTime,
        runRpc
      );
      result.score += rebuyScore.score;
      result.rebuy_activity = rebuyScore.hasRebuy;
      result.reasoning.push(rebuyScore.reason);
      if (rebuyScore.flag) {
        result.flags.push(rebuyScore.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Re-buy behavior check failed: ${e?.message || "Unknown"}`);
    }

    // [3] Multiple Wallets Linked (0–3 points)
    try {
      const walletLinkScore = await checkMultipleWallets(
        connection,
        tokenMint,
        creatorWallets,
        poolCreationTime,
        runRpc
      );
      result.score += walletLinkScore.score;
      result.reasoning.push(walletLinkScore.reason);
      if (walletLinkScore.flag) {
        result.flags.push(walletLinkScore.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ Multiple wallets check failed: ${e?.message || "Unknown"}`);
    }

    // [4] LP Interaction (0–3 points)
    try {
      const lpInteractionScore = await checkLPInteraction(
        connection,
        tokenMint,
        poolAddress,
        creatorWallets,
        poolCreationTime,
        runRpc
      );
      result.score += lpInteractionScore.score;
      result.reasoning.push(lpInteractionScore.reason);
      if (lpInteractionScore.flag) {
        result.flags.push(lpInteractionScore.flag);
      }
    } catch (e: any) {
      result.reasoning.push(`⚠️ LP interaction check failed: ${e?.message || "Unknown"}`);
    }

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during dev behavior analysis: ${error?.message || "Unknown error"}`);
  }

  return result;
}

/**
 * [1] Check for Early Dumps (0–6 points)
 */
async function checkEarlyDumps(
  connection: Connection,
  tokenMint: PublicKey,
  creatorWallets: string[],
  poolCreationTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; dumpCount: number; flag?: string; devWallet?: string }> {
  // In production, this would analyze transaction history for large sells from creator wallets
  // For now, we'll check if creator wallets still hold significant amounts
  
  try {
    if (creatorWallets.length === 0) {
      return { score: 3, reason: "⚠️ No creator wallets identified", dumpCount: 0 };
    }

    // Check token balances for creator wallets
    let totalCreatorBalance = 0;
    let dumpCount = 0;
    let devWallet = creatorWallets[0];

    for (const wallet of creatorWallets) {
      try {
        const walletPubkey = new PublicKey(wallet);
        const tokenAccounts = await runRpc(() =>
          connection.getParsedTokenAccountsByOwner(walletPubkey, {
            mint: tokenMint,
          }, "confirmed")
        );

        let balance = 0;
        for (const account of tokenAccounts.value) {
          const amount = account.account.data.parsed.info.tokenAmount.uiAmount || 0;
          balance += amount;
        }

        if (balance === 0) {
          dumpCount++;
        }
        totalCreatorBalance += balance;
      } catch (e) {
        // Wallet might not exist or have token accounts
        dumpCount++;
      }
    }

    let score = 0;
    let reason = "";
    let flag: string | undefined;

    if (dumpCount === creatorWallets.length) {
      score = 0;
      reason = `❌ Early dumps: All creator wallets dumped (${dumpCount} wallets)`;
      flag = "ALL_CREATORS_DUMPED";
    } else if (dumpCount > 0) {
      score = 2;
      reason = `⚠️ Early dumps: ${dumpCount}/${creatorWallets.length} creator wallets dumped`;
      flag = "SOME_CREATORS_DUMPED";
    } else {
      score = 6;
      reason = `✅ Early dumps: No dumps detected (creators still holding)`;
    }

    return { score, reason, dumpCount, flag, devWallet };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error checking early dumps: ${e?.message || "Unknown"}`, dumpCount: 0 };
  }
}

/**
 * [2] Check Re-buy Behavior (0–5 points)
 */
async function checkRebuyBehavior(
  connection: Connection,
  tokenMint: PublicKey,
  creatorWallets: string[],
  poolCreationTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; hasRebuy: boolean; flag?: string }> {
  // In production, this would analyze transaction history for buys after initial sell
  // For now, we'll check if creator wallets currently hold tokens (suggesting re-buy or holding)
  
  try {
    if (creatorWallets.length === 0) {
      return { score: 2, reason: "⚠️ No creator wallets to check", hasRebuy: false };
    }

    let hasHoldings = false;
    for (const wallet of creatorWallets) {
      try {
        const walletPubkey = new PublicKey(wallet);
        const tokenAccounts = await runRpc(() =>
          connection.getParsedTokenAccountsByOwner(walletPubkey, {
            mint: tokenMint,
          }, "confirmed")
        );

        for (const account of tokenAccounts.value) {
          const amount = account.account.data.parsed.info.tokenAmount.uiAmount || 0;
          if (amount > 0) {
            hasHoldings = true;
            break;
          }
        }
        if (hasHoldings) break;
      } catch (e) {
        // Continue checking other wallets
      }
    }

    let score = 0;
    let reason = "";

    if (hasHoldings) {
      score = 5;
      reason = `✅ Re-buy behavior: Creators still holding (positive signal)`;
    } else {
      score = 0;
      reason = `❌ Re-buy behavior: No holdings detected (no re-buy activity)`;
    }

    return { score, reason, hasRebuy: hasHoldings };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error checking re-buy behavior: ${e?.message || "Unknown"}`, hasRebuy: false };
  }
}

/**
 * [3] Check Multiple Wallets Linked (0–3 points)
 */
async function checkMultipleWallets(
  connection: Connection,
  tokenMint: PublicKey,
  creatorWallets: string[],
  poolCreationTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; flag?: string }> {
  // In production, this would use on-chain analysis to detect wallet clustering
  // For now, we'll use the number of creator wallets as a proxy
  
  let score = 0;
  let reason = "";
  let flag: string | undefined;

  if (creatorWallets.length === 0) {
    score = 1;
    reason = "⚠️ Multiple wallets: No creator wallets identified";
  } else if (creatorWallets.length === 1) {
    score = 3;
    reason = `✅ Multiple wallets: Single creator wallet (clean)`;
  } else if (creatorWallets.length <= 3) {
    score = 2;
    reason = `⚠️ Multiple wallets: ${creatorWallets.length} creator wallets (moderate)`;
  } else {
    score = 0;
    reason = `❌ Multiple wallets: ${creatorWallets.length} creator wallets (suspicious clustering)`;
    flag = "SUSPICIOUS_WALLET_CLUSTERING";
  }

  return { score, reason, flag };
}

/**
 * [4] Check LP Interaction (0–3 points)
 */
async function checkLPInteraction(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  creatorWallets: string[],
  poolCreationTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string; flag?: string }> {
  // In production, this would check if creator wallets interact with LP (adding/removing liquidity)
  // For now, we'll return a neutral score
  
  // If LP is burned (checked in anti-rug), that's a positive signal
  // If creators are interacting with LP post-launch, that could be suspicious
  
  return {
    score: 2,
    reason: "⚠️ LP interaction: Cannot fully verify (requires transaction history analysis)",
  };
}
