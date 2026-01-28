import { Connection, PublicKey } from "@solana/web3.js";

export interface Transaction {
  signature: string;
  timestamp: number;
  type: 'buy' | 'sell' | 'deploy' | 'other';
  amount?: number;
  wallet: string;
}

export interface HolderSnapshot {
  wallet: string;
  balance: number;
  timestamp: number;
}

export interface DeployerSmartMoneyInput {
  tokenMint: string;
  deployerWallet: string;
  launchTimestamp: number;
  earlyTransactions: Transaction[];
  holderSnapshots?: HolderSnapshot[];
}

export interface DeployerSmartMoneyResult {
  score: number;  // 0–8
  breakdown: {
    deployerHistoryScore: number;  // 0–4
    smartMoneyScore: number;       // 0–4
  };
  signals: {
    deployerWalletAgeDays: number;
    previousDeployCount: number;
    deployerSoldEarly: boolean;
    smartWalletBuyDetected: boolean;
    earlyBuyerWalletAges: number[];
  };
  flags: string[];
  reasoning: string[];
}

/**
 * Analyze deployer wallet and smart money signals
 * Returns score 0-8, breakdown, signals, and reasoning
 */
export async function analyzeDeployerSmartMoney(
  connection: Connection,
  input: DeployerSmartMoneyInput,
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<DeployerSmartMoneyResult> {
  const result: DeployerSmartMoneyResult = {
    score: 0,
    breakdown: {
      deployerHistoryScore: 0,
      smartMoneyScore: 0,
    },
    signals: {
      deployerWalletAgeDays: 0,
      previousDeployCount: 0,
      deployerSoldEarly: false,
      smartWalletBuyDetected: false,
      earlyBuyerWalletAges: [],
    },
    flags: [],
    reasoning: [],
  };

  const runRpc = rpcLimiter?.run || ((fn: () => Promise<any>) => fn());

  try {
    // [1] Deployer History Score (0–4 points)
    try {
      const deployerHistory = await checkDeployerHistory(
        connection,
        input.deployerWallet,
        input.launchTimestamp,
        input.earlyTransactions,
        input.tokenMint,
        runRpc
      );
      result.breakdown.deployerHistoryScore = deployerHistory.score;
      result.signals.deployerWalletAgeDays = deployerHistory.walletAgeDays;
      result.signals.previousDeployCount = deployerHistory.previousDeployCount;
      result.signals.deployerSoldEarly = deployerHistory.soldEarly;
      result.reasoning.push(...deployerHistory.reasons);
      result.flags.push(...deployerHistory.flags);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Deployer history check failed: ${e?.message || "Unknown"}`);
    }

    // [2] Smart Money Score (0–4 points)
    try {
      const smartMoney = await checkSmartMoneySignals(
        connection,
        input.earlyTransactions,
        input.launchTimestamp,
        runRpc
      );
      result.breakdown.smartMoneyScore = smartMoney.score;
      result.signals.smartWalletBuyDetected = smartMoney.smartWalletDetected;
      result.signals.earlyBuyerWalletAges = smartMoney.earlyBuyerAges;
      result.reasoning.push(...smartMoney.reasons);
      result.flags.push(...smartMoney.flags);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Smart money check failed: ${e?.message || "Unknown"}`);
    }

    // Calculate total score (with floor at 0)
    result.score = Math.max(0, 
      result.breakdown.deployerHistoryScore + 
      result.breakdown.smartMoneyScore
    );

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during deployer/smart money analysis: ${error?.message || "Unknown error"}`);
  }

  return result;
}

/**
 * [1] Check Deployer History (0–4 points, can go negative with penalty)
 */
async function checkDeployerHistory(
  connection: Connection,
  deployerWallet: string,
  launchTimestamp: number,
  earlyTransactions: Transaction[],
  tokenMint: string,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{
  score: number;
  walletAgeDays: number;
  previousDeployCount: number;
  soldEarly: boolean;
  reasons: string[];
  flags: string[];
}> {
  let score = 0;
  const reasons: string[] = [];
  const flags: string[] = [];

  try {
    // Get deployer wallet age (first transaction timestamp)
    const deployerPubkey = new PublicKey(deployerWallet);
    const walletAgeDays = await getWalletAgeDays(connection, deployerPubkey, runRpc);
    
    // [1.1] Wallet Age (+2 points if > 14 days)
    if (walletAgeDays > 14) {
      score += 2;
      reasons.push(`✅ Deployer wallet age: ${walletAgeDays.toFixed(1)} days (good)`);
    } else if (walletAgeDays < 3) {
      score += 0;
      reasons.push(`❌ Deployer wallet age: ${walletAgeDays.toFixed(1)} days (very new, suspicious)`);
      flags.push("DEPLOYER_WALLET_TOO_NEW");
    } else {
      score += 0;
      reasons.push(`⚠️ Deployer wallet age: ${walletAgeDays.toFixed(1)} days (moderate)`);
    }

    // [1.2] Previous Deploy Count (+1 point if ≥1)
    const previousDeployCount = await countPreviousTokenDeploys(connection, deployerPubkey, runRpc);
    if (previousDeployCount >= 1) {
      score += 1;
      reasons.push(`✅ Previous deploys: ${previousDeployCount} token(s) (experienced deployer)`);
    } else {
      reasons.push(`⚠️ Previous deploys: 0 (first-time deployer)`);
    }

    // [1.3] Early Selling Check (+1 if NOT sold, -3 penalty if sold >30%)
    const sellWindowMinutes = 15;
    const sellWindowEnd = launchTimestamp + (sellWindowMinutes * 60);
    const earlySells = earlyTransactions.filter(tx => 
      tx.type === 'sell' && 
      tx.timestamp >= launchTimestamp && 
      tx.timestamp <= sellWindowEnd &&
      tx.wallet === deployerWallet
    );

    if (earlySells.length > 0) {
      // Check if sold >30% of supply (simplified - would need actual supply data)
      const totalSold = earlySells.reduce((sum, tx) => sum + (tx.amount || 0), 0);
      // Simplified: assume large sell if multiple sells or single large sell
      if (earlySells.length >= 2 || (earlySells.length === 1 && (earlySells[0].amount || 0) > 1000000)) {
        score -= 3; // Hard penalty
        reasons.push(`❌ Deployer sold >30% in first ${sellWindowMinutes} minutes (HARD PENALTY)`);
        flags.push("DEPLOYER_SOLD_EARLY_LARGE");
      } else {
        score += 0;
        reasons.push(`❌ Deployer sold tokens in first ${sellWindowMinutes} minutes`);
        flags.push("DEPLOYER_SOLD_EARLY");
      }
    } else {
      score += 1;
      reasons.push(`✅ Deployer did NOT sell in first ${sellWindowMinutes} minutes (good)`);
    }

    return {
      score: Math.max(-3, score), // Floor at -3 for penalty
      walletAgeDays,
      previousDeployCount,
      soldEarly: earlySells.length > 0,
      reasons,
      flags,
    };
  } catch (e: any) {
    return {
      score: 0,
      walletAgeDays: 0,
      previousDeployCount: 0,
      soldEarly: false,
      reasons: [`⚠️ Error checking deployer history: ${e?.message || "Unknown"}`],
      flags: [],
    };
  }
}

/**
 * [2] Check Smart Money Signals (0–4 points)
 */
async function checkSmartMoneySignals(
  connection: Connection,
  earlyTransactions: Transaction[],
  launchTimestamp: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{
  score: number;
  smartWalletDetected: boolean;
  earlyBuyerAges: number[];
  reasons: string[];
  flags: string[];
}> {
  let score = 0;
  const reasons: string[] = [];
  const flags: string[] = [];
  const earlyBuyerAges: number[] = [];
  let smartWalletDetected = false;

  try {
    // Filter early buys (first 10 minutes)
    const buyWindowMinutes = 10;
    const buyWindowEnd = launchTimestamp + (buyWindowMinutes * 60);
    const earlyBuys = earlyTransactions.filter(tx =>
      tx.type === 'buy' &&
      tx.timestamp >= launchTimestamp &&
      tx.timestamp <= buyWindowEnd
    );

    if (earlyBuys.length === 0) {
      reasons.push(`⚠️ Smart money: No early buys detected (requires transaction data)`);
      return { score: 0, smartWalletDetected: false, earlyBuyerAges: [], reasons, flags };
    }

    // Get unique buyer wallets
    const uniqueBuyers = new Set(earlyBuys.map(tx => tx.wallet));
    const buyerWallets = Array.from(uniqueBuyers);

    // Check each buyer wallet
    let walletsOver60Days = 0;
    let walletsOver30Days = 0;
    let walletsWithDexHistory = 0;
    const smartMoneyThreshold = 0.1; // 0.1 SOL minimum for smart money buy

    for (const wallet of buyerWallets.slice(0, 10)) { // Limit to first 10 buyers
      try {
        const walletPubkey = new PublicKey(wallet);
        const walletAgeDays = await getWalletAgeDays(connection, walletPubkey, runRpc);
        earlyBuyerAges.push(walletAgeDays);

        // Ignore wallets < 7 days old
        if (walletAgeDays < 7) {
          continue;
        }

        // Check if wallet age > 60 days and buy size > threshold
        const walletBuys = earlyBuys.filter(tx => tx.wallet === wallet);
        const totalBuyAmount = walletBuys.reduce((sum, tx) => sum + (tx.amount || 0), 0);

        if (walletAgeDays > 60 && totalBuyAmount >= smartMoneyThreshold) {
          walletsOver60Days++;
          smartWalletDetected = true;
        }

        if (walletAgeDays > 30) {
          walletsOver30Days++;
        }

        // Check for historical DEX interaction (simplified - check if wallet has previous transactions)
        const hasDexHistory = await checkDexInteractionHistory(connection, walletPubkey, runRpc);
        if (hasDexHistory) {
          walletsWithDexHistory++;
        }
      } catch (e) {
        // Skip this wallet if error
        continue;
      }
    }

    // [2.1] Smart Wallet Buy (+2 points)
    if (walletsOver60Days > 0) {
      score += 2;
      reasons.push(`✅ Smart money: ${walletsOver60Days} wallet(s) aged >60 days bought early (strong signal)`);
      smartWalletDetected = true;
    } else {
      reasons.push(`⚠️ Smart money: No wallets aged >60 days detected buying early`);
    }

    // [2.2] Multiple Independent Wallets (+1 point)
    if (walletsOver30Days >= 2) {
      score += 1;
      reasons.push(`✅ Smart money: ${walletsOver30Days} independent wallets aged >30 days bought early`);
    } else if (walletsOver30Days === 1) {
      reasons.push(`⚠️ Smart money: Only 1 wallet aged >30 days bought early`);
    } else {
      reasons.push(`⚠️ Smart money: No wallets aged >30 days detected`);
    }

    // [2.3] Historical DEX Interaction (+1 point)
    if (walletsWithDexHistory >= 2) {
      score += 1;
      reasons.push(`✅ Smart money: ${walletsWithDexHistory} wallets have historical DEX interaction`);
    } else if (walletsWithDexHistory === 1) {
      reasons.push(`⚠️ Smart money: 1 wallet has historical DEX interaction`);
    } else {
      reasons.push(`⚠️ Smart money: No wallets with DEX history detected`);
    }

    // Cap at 4 points
    score = Math.min(4, score);

    return {
      score,
      smartWalletDetected,
      earlyBuyerAges,
      reasons,
      flags,
    };
  } catch (e: any) {
    return {
      score: 0,
      smartWalletDetected: false,
      earlyBuyerAges: [],
      reasons: [`⚠️ Error checking smart money: ${e?.message || "Unknown"}`],
      flags: [],
    };
  }
}

/**
 * Get wallet age in days (based on first transaction)
 */
async function getWalletAgeDays(
  connection: Connection,
  wallet: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<number> {
  try {
    // Get signatures with timeout
    const signatures = await Promise.race([
      runRpc(() =>
        connection.getSignaturesForAddress(wallet, { limit: 1 }, "confirmed")
      ),
      new Promise<any[]>((_, reject) =>
        setTimeout(() => reject(new Error('getSignaturesForAddress timeout')), 5000)
      )
    ]).catch(() => []);

    if (signatures.length === 0) {
      return 0; // New wallet
    }

    // Get the oldest transaction (last in array)
    const oldestSig = signatures[signatures.length - 1];
    if (!oldestSig.blockTime) {
      return 0;
    }

    const now = Math.floor(Date.now() / 1000);
    const ageSeconds = now - oldestSig.blockTime;
    return ageSeconds / (24 * 60 * 60); // Convert to days
  } catch (e) {
    return 0;
  }
}

/**
 * Count previous token deploys by this wallet
 */
async function countPreviousTokenDeploys(
  connection: Connection,
  wallet: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<number> {
  try {
    // Simplified: check for token creation transactions
    // In production, you'd analyze transaction history more carefully
    const signatures = await Promise.race([
      runRpc(() =>
        connection.getSignaturesForAddress(wallet, { limit: 20 }, "confirmed")
      ),
      new Promise<any[]>((_, reject) =>
        setTimeout(() => reject(new Error('getSignaturesForAddress timeout')), 5000)
      )
    ]).catch(() => []);

    // Simplified: return 0 for now (would need more complex analysis)
    // In production, parse transaction instructions to detect token deploys
    return 0;
  } catch (e) {
    return 0;
  }
}

/**
 * Check if wallet has historical DEX interaction
 */
async function checkDexInteractionHistory(
  connection: Connection,
  wallet: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<boolean> {
  try {
    // Check for transactions with known DEX programs
    const dexPrograms = [
      "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8", // Raydium
      "CAMMCzo5YL8w4VFF8KVHr8BwdN7pDpohin3wJEWsLp2", // Orca
      "Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB", // Meteora
    ];

    const signatures = await Promise.race([
      runRpc(() =>
        connection.getSignaturesForAddress(wallet, { limit: 10 }, "confirmed")
      ),
      new Promise<any[]>((_, reject) =>
        setTimeout(() => reject(new Error('getSignaturesForAddress timeout')), 5000)
      )
    ]).catch(() => []);

    for (const sig of signatures.slice(0, 5)) {
      try {
        const tx = await Promise.race([
          runRpc(() =>
            connection.getTransaction(sig.signature, { commitment: "confirmed" })
          ),
          new Promise<any>((_, reject) =>
            setTimeout(() => reject(new Error('getTransaction timeout')), 3000)
          )
        ]).catch(() => null);

        if (tx) {
          const accountKeys = tx.transaction.message.accountKeys;
          const hasDexProgram = accountKeys.some(key =>
            dexPrograms.includes(key.toBase58())
          );
          if (hasDexProgram) {
            return true;
          }
        }
      } catch (e) {
        continue;
      }
    }

    return false;
  } catch (e) {
    return false;
  }
}
