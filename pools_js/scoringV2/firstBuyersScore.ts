/**
 * First Buyers Quality Module (15 points)
 * Analyze first 10-20 buyers for wallet age, buy spacing, and bot patterns
 */

import { Connection, PublicKey } from "@solana/web3.js";
import {
  fetchSolscanAccountTokens,
  fetchSolscanTransaction,
} from "../solscanClient.js";
import { Config } from "../utils.js";

type BirdeyeTrade = {
  wallet: string;
  timestamp: number;
  amount: number;
  side: "buy" | "sell";
  txHash?: string;
};

const BIRDEYE_EARLY_CACHE_MS = parseInt(process.env.BIRDEYE_EARLY_CACHE_MS || "90000", 10);
const BIRDEYE_EARLY_LIMIT = parseInt(process.env.BIRDEYE_EARLY_LIMIT || "100", 10);
const BIRDEYE_API_KEY = process.env.BIRDEYE_API_KEY || "";
const birdeyeEarlyCache = new Map<string, { ts: number; trades: BirdeyeTrade[] | null }>();
const FIRST_BUYERS_EARLY_WINDOW_MS = parseInt(process.env.FIRST_BUYERS_EARLY_WINDOW_MS || "120000", 10);
const FIRST_BUYERS_CUTOFF_SEC = parseInt(process.env.FIRST_BUYERS_CUTOFF_SEC || "1800", 10);
const FIRST_BUYERS_SEASONED_DAYS = parseFloat(process.env.FIRST_BUYERS_SEASONED_DAYS || "3");
const FIRST_BUYERS_SOL_BALANCE_THRESHOLD = parseFloat(process.env.FIRST_BUYERS_SOL_BALANCE_THRESHOLD || "0.5");
const FIRST_BUYERS_HOLD_PERSISTENCE_FLAG_RATIO = parseFloat(
  process.env.FIRST_BUYERS_HOLD_PERSISTENCE_FLAG_RATIO || "0.15"
);
const BIRDEYE_EARLY_MAX_RETRIES = parseInt(process.env.BIRDEYE_EARLY_MAX_RETRIES || "3", 10);
const BIRDEYE_EARLY_RETRY_MS = parseInt(process.env.BIRDEYE_EARLY_RETRY_MS || "30000", 10);

async function fetchBirdeyeEarlyTrades(
  mint: string,
  options?: { force?: boolean }
): Promise<BirdeyeTrade[] | null> {
  if (!BIRDEYE_API_KEY) return null;
  const now = Date.now();
  const cached = birdeyeEarlyCache.get(mint);
  if (!options?.force && cached && now - cached.ts < BIRDEYE_EARLY_CACHE_MS) {
    logBirdeyeFetchResult(mint, cached.trades, 0, "cache hit");
    return cached.trades;
  }

  try {
    const fetchStart = Date.now();
    const url = `https://public-api.birdeye.so/defi/token_trades?address=${mint}&limit=${BIRDEYE_EARLY_LIMIT}&side=buy`;
    const res = await fetch(url, {
      headers: {
        accept: "application/json",
        "x-chain": "solana",
        "X-API-KEY": BIRDEYE_API_KEY,
      },
    });
    if (!res.ok) {
      birdeyeEarlyCache.set(mint, { ts: now, trades: null });
      logBirdeyeFetchResult(mint, null, Date.now() - fetchStart, "http error");
      return null;
    }
    const body = await res.json();
    const trades: BirdeyeTrade[] = (body?.data?.trades || body?.trades || [])
      .map((t: any) => ({
        wallet: (t.wallet || t.buyer?.address || "").trim(),
        timestamp: Math.floor((t.timestamp || t.blockTime || 0) / 1000),
        amount: Number(t.amount || t.baseAmount || 0),
        side: (t.side || t.direction || "buy").toLowerCase() === "sell" ? "sell" : "buy",
        txHash: t.txHash || t.hash || t.signature,
      }))
      .filter((t: BirdeyeTrade) => t.wallet && t.side === "buy" && t.timestamp > 0);

    birdeyeEarlyCache.set(mint, { ts: now, trades });
    logBirdeyeFetchResult(mint, trades, Date.now() - fetchStart, "remote");
    return trades;
  } catch {
    birdeyeEarlyCache.set(mint, { ts: now, trades: null });
    logBirdeyeFetchResult(mint, null, 0, "exception");
    return null;
  }
}

export interface FirstBuyersResult {
  score: number; // 0-15
  notes: string[];
  flags: string[];
  classification: 'CLEAN' | 'MIXED' | 'SNIPER_HEAVY';
  status?: string;
}

/**
 * Analyze first buyers quality
 */
export async function analyzeFirstBuyers(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>,
  creatorWallets: string[] = []
): Promise<FirstBuyersResult> {
  const result: FirstBuyersResult = {
    score: 0,
    notes: [],
    flags: [],
    classification: 'MIXED',
  };

  if (!poolCreationTime) {
    result.notes.push('⚠️ Pool creation time unknown');
    return result;
  }

  try {
    const mintAddress = tokenMint.toBase58();
    let trades = await fetchBirdeyeEarlyTrades(mintAddress);
    let retryCount = 0;
    const earlyRetryWindow = Math.max(FIRST_BUYERS_EARLY_WINDOW_MS, 180000);
    while (
      (!trades || trades.length === 0) &&
      Date.now() - poolCreationTime * 1000 < earlyRetryWindow &&
      retryCount < BIRDEYE_EARLY_MAX_RETRIES
    ) {
      await sleep(BIRDEYE_EARLY_RETRY_MS);
      trades = await fetchBirdeyeEarlyTrades(mintAddress, { force: true });
      retryCount++;
    }

    let usedFallback = false;
    if ((!trades || trades.length === 0) && poolAddress) {
      const fallbackTrades = await fetchFirstBuyersFromRpc(
        connection,
        tokenMint,
        poolAddress,
        runRpc
      );
      console.log(
        `[FirstBuyers] RPC fallback for ${mintAddress}: ${fallbackTrades.length} buyer records`
      );
      if (fallbackTrades.length > 0) {
        trades = fallbackTrades;
        usedFallback = true;
      }
    }
    if (!trades || trades.length === 0) {
      result.notes.push('First Buyers: PENDING (awaiting trades)');
      result.status = 'PENDING';
      return result;
    }

    const uniqueBuyers = buildUniqueBuyers(trades, poolCreationTime + FIRST_BUYERS_CUTOFF_SEC); // first X minutes
    if (uniqueBuyers.length === 0) {
      result.notes.push('First Buyers: PENDING (no buyers within cutoff)');
      result.status = 'PENDING';
      return result;
    }

    const uniqueCount = uniqueBuyers.length;
    const totalBuyVolume = uniqueBuyers.reduce((sum, buy) => sum + buy.amount, 0);
    const tokenAgeMs = poolCreationTime ? Date.now() - poolCreationTime * 1000 : Number.MAX_SAFE_INTEGER;
    const earlyWindow = tokenAgeMs < FIRST_BUYERS_EARLY_WINDOW_MS;
    if (earlyWindow) {
      result.status = 'EARLY';
      result.notes.push(`First Buyers: EARLY (${Math.floor(tokenAgeMs / 1000)}s since pool creation)`);
    }

    // [1] Unique Early Buyers (0-6)
    const uniqueScoreInfo = scoreUniqueBuyers(uniqueCount, totalBuyVolume);
    result.score += uniqueScoreInfo.score;
    result.notes.push(uniqueScoreInfo.note);

    const firstTxSig = uniqueBuyers[0]?.signature;
    if (firstTxSig) {
      const txDetails = await fetchSolscanTransaction(firstTxSig);
      if (txDetails) {
        const txTime = txDetails?.blockTime
          ? new Date(txDetails.blockTime * 1000).toISOString()
          : txDetails?.timestamp;
        if (txTime) {
          result.notes.push(`ℹ️ Solscan tx ${firstTxSig} at ${txTime}`);
        }
      }
    }

    // [2] Wallet Quality (0-4)
    const walletQualityScore = await analyzeWalletQuality(connection, uniqueBuyers, runRpc);
    result.score += walletQualityScore.score;
    result.notes.push(...walletQualityScore.notes);
    if (walletQualityScore.flag) result.flags.push(walletQualityScore.flag);

    // [3] Hold Persistence (0-3)
    const holdingScore = await analyzeHoldPersistence(connection, tokenMint, uniqueBuyers, runRpc);
    result.score += holdingScore.score;
    result.notes.push(...holdingScore.notes);
    if (holdingScore.flag) result.flags.push(holdingScore.flag);

    // [4] Dev Contamination Penalty (0-2)
    const devScoreResult = scoreDevInvolvement(uniqueBuyers, creatorWallets);
    result.score += devScoreResult.score;
    result.notes.push(devScoreResult.note);
    if (devScoreResult.flag) result.flags.push(devScoreResult.flag);

    if (!earlyWindow && trades.length < 6 && !usedFallback) {
      result.notes.push('First Buyers: EARLY (data still accumulating)');
      result.status = result.status || 'EARLY';
    }

    const bundlerScoreInfo = analyzeBundlerPatterns(uniqueBuyers);
    if (bundlerScoreInfo.score > 0) {
      result.score += bundlerScoreInfo.score;
      result.notes.push(...bundlerScoreInfo.notes);
    }

    result.score = Math.min(result.score, 15);
    if (result.score >= 12 && result.flags.length === 0) {
      result.classification = 'CLEAN';
    } else if (result.score < 6 || result.flags.length >= 2) {
      result.classification = 'SNIPER_HEAVY';
    } else {
      result.classification = 'MIXED';
    }

  } catch (error: any) {
    result.notes.push(`⚠️ First buyers analysis error: ${error?.message || 'Unknown'}`);
  }

  const minScore = Config.FIRST_BUYERS_MIN_SCORE || 0;
  result.score = Math.max(result.score, minScore);
  result.score = Math.min(result.score, 15);
  return result;
}

interface BuyTransaction {
  wallet: string;
  timestamp: number;
  amount: number;
  signature?: string;
}

function buildUniqueBuyers(trades: BirdeyeTrade[], cutoff: number): BuyTransaction[] {
  const seen = new Map<string, BuyTransaction>();
  const filtered = trades
    .filter((trade) => trade.side === "buy" && trade.timestamp <= cutoff)
    .sort((a, b) => a.timestamp - b.timestamp);

  for (const trade of filtered) {
    const wallet = trade.wallet;
    if (!seen.has(wallet)) {
      seen.set(wallet, {
        wallet,
        timestamp: trade.timestamp,
        amount: trade.amount,
        signature: trade.txHash,
      });
    }
  }

  return Array.from(seen.values()).slice(0, 12);
}

async function fetchFirstBuyersFromRpc(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<BirdeyeTrade[]> {
  const signatures = await runRpc(() =>
    connection.getSignaturesForAddress(poolAddress, { limit: 6 })
  );
  const buyers: BirdeyeTrade[] = [];

  for (const signatureInfo of signatures) {
    try {
      const tx = await runRpc(() =>
        connection.getParsedTransaction(signatureInfo.signature, "confirmed")
      );
      if (!tx || !tx.meta) continue;
      const mintAddress = tokenMint.toBase58();
      const postEntries = (tx.meta.postTokenBalances || []).filter(
        (entry) => entry.mint === mintAddress
      );
      for (const tokenEntry of postEntries) {
        const preEntry = (tx.meta.preTokenBalances || []).find(
          (entry) => entry.accountIndex === tokenEntry.accountIndex
        );
        const before = getTokenAmount(preEntry?.uiTokenAmount);
        const after = getTokenAmount(tokenEntry.uiTokenAmount);
        const diff = after - before;
        if (diff <= 0) continue;

        const owner =
          tokenEntry.owner ||
          tx.transaction.message.accountKeys[tokenEntry.accountIndex]?.pubkey;
        if (!owner) continue;

        buyers.push({
          wallet: owner,
          timestamp: Math.floor((tx.blockTime || Date.now() / 1000)),
          amount: diff,
          side: "buy",
          txHash: signatureInfo.signature,
        });
      }
    } catch {
      continue;
    }
    if (buyers.length >= 5) break;
  }

  return buyers;
}

function getTokenAmount(tokenAmount?: { uiAmount?: number; amount?: string }): number {
  if (!tokenAmount) return 0;
  if (typeof tokenAmount.uiAmount === "number") {
    return tokenAmount.uiAmount;
  }
  if (typeof tokenAmount.amount === "string") {
    return Number(tokenAmount.amount);
  }
  return 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function logBirdeyeFetchResult(
  mint: string,
  trades: BirdeyeTrade[] | null,
  duration: number,
  source: string
): void {
  const count = trades?.length ?? 0;
  console.log(
    `[FirstBuyers] Birdeye ${source} for ${mint}: ${count} trades (duration ${duration}ms)`
  );
}

function scoreUniqueBuyers(count: number, volume: number): { score: number; note: string } {
  if (count >= 10) {
    return { score: 6, note: `🧲 Unique buyers: ${count} → 6/6` };
  }

  if (count >= 6) {
    return { score: 5, note: `🧲 Unique buyers: ${count} → 5/6` };
  }

  if (count >= 3) {
    return { score: 3, note: `🧲 Unique buyers: ${count} → 3/6` };
  }

  if (count === 2) {
    return { score: 2, note: `🧲 Unique buyers: ${count} → 2/6` };
  }

  if (count === 1) {
    const volumeScore = Math.min(2, Math.floor(volume / 1000));
    return {
      score: Math.max(1, volumeScore),
      note: `🧲 Single buyer + volume ${volume.toFixed(0)} → ${Math.max(1, volumeScore)}/6`,
    };
  }

  if (count === 0) {
    return { score: 1, note: '🧲 Unique buyers: 0 → 1/6 (waiting for first buyer)' };
  }

  return { score: 0, note: `🧲 Unique buyers: ${count} → 0/6` };
}

async function analyzeWalletQuality(
  connection: Connection,
  buys: BuyTransaction[],
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  const notes: string[] = [];
  const unique = buys.slice(0, 12);
  const agePromises = unique.map(async (trade) => ({
    wallet: trade.wallet,
    age: await getWalletAgeDays(connection, new PublicKey(trade.wallet), runRpc),
  }));
  const ageResults = await Promise.all(agePromises);
  const seasonedWallets = ageResults.filter((r) => r.age >= FIRST_BUYERS_SEASONED_DAYS).length;
  const ageRatio = seasonedWallets / Math.max(1, unique.length);

  const ageScore = Math.min(2, ageRatio * 2);
  notes.push(
    `ℹ️ Wallet age coverage: ${(ageRatio * 100).toFixed(0)}% >=${FIRST_BUYERS_SEASONED_DAYS}d → ${ageScore.toFixed(2)}/2`
  );

  let wealthyWallets = 0;
  for (const trade of unique) {
    const balance = await getWalletSolBalance(connection, new PublicKey(trade.wallet), runRpc);
    if (balance >= FIRST_BUYERS_SOL_BALANCE_THRESHOLD) {
      wealthyWallets++;
    }
  }
  const wealthRatio = wealthyWallets / Math.max(1, unique.length);
  const wealthScore = Math.min(2, wealthRatio * 2);
  notes.push(
    `ℹ️ Wallet liquidity: ${(wealthRatio * 100).toFixed(0)}% >${FIRST_BUYERS_SOL_BALANCE_THRESHOLD} SOL → ${wealthScore.toFixed(2)}/2`
  );

  const totalScore = ageScore + wealthScore;
  return { score: totalScore, notes };
}

async function analyzeHoldPersistence(
  connection: Connection,
  tokenMint: PublicKey,
  buys: BuyTransaction[],
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  const notes: string[] = [];
  if (buys.length === 0) {
    return { score: 0, notes: ['⚠️ No buys for persistence check'] };
  }

  let holdingCount = 0;
  let checkedCount = 0;
  for (const buyer of buys) {
    let balance = await getTokenBalance(connection, tokenMint, buyer.wallet, runRpc);
    if (balance === 0) {
      balance = await getTokenBalanceSolscan(tokenMint, buyer.wallet);
    }
    if (balance > 0) {
      holdingCount++;
    }
    checkedCount++;
  }
  const ratio = holdingCount / Math.max(1, buys.length);
  const effectiveRatio = ratio === 0 ? 0.15 : ratio;
  const score = Math.min(3, effectiveRatio * 3);
  notes.push(`ℹ️ Hold persistence: ${(ratio * 100).toFixed(0)}% holdings → ${score.toFixed(2)}/3`);
  const flag =
    ratio < FIRST_BUYERS_HOLD_PERSISTENCE_FLAG_RATIO ? 'LOW_HOLD_PERSISTENCE' : undefined;
  if (flag) notes.push('❌ Hold persistence: very low retention');
  return { score, notes, flag };
}

function scoreDevInvolvement(
  buys: BuyTransaction[],
  creatorWallets: string[]
): { score: number; note: string; flag?: string } {
  const normalizedCreators = new Set(creatorWallets.map((address) => address.toLowerCase()));
  const devBuys = buys.filter((buy) => normalizedCreators.has(buy.wallet.toLowerCase()));
  const uniqueBuyers = new Set(buys.map((buy) => buy.wallet.toLowerCase()));
  const devRatio = devBuys.length / Math.max(1, uniqueBuyers.size);

  let score = 2;
  let note = '✅ Dev contamination: no creator buys detected';
  let flag: string | undefined;

  if (devRatio >= 0.8) {
    score = 0;
    note = '❌ Dev contamination: creators dominate early liquidity';
    flag = 'DEV_DOMINANCE';
  } else if (devRatio >= 0.4) {
    score = 1;
    note = '⚠️ Dev contamination: creators involved but not dominating';
    flag = 'DEV_CONTAMINATION';
  } else if (devRatio >= 0.1) {
    score = 1.5;
    note = '⚠️ Dev contamination: minimal creator involvement';
  }

  return { score, note, flag };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function analyzeBundlerPatterns(buys: BuyTransaction[]): { score: number; notes: string[] } {
  const notes: string[] = [];
  if (buys.length === 0) {
    return { score: 0, notes };
  }

  const timestamps = buys.map((buy) => buy.timestamp).sort((a, b) => a - b);
  const clusterScore = evaluateTimingClusterScore(timestamps);
  const similarityScore = evaluateWalletSimilarity(buys);
  const varianceScore = evaluateAmountVariance(buys);

  const totalScore = clamp(clusterScore + similarityScore + varianceScore, 0, 3);
  if (totalScore === 0) {
    return { score: 0, notes };
  }

  notes.push(
    `🧱 Bundler metrics: timing ${clusterScore.toFixed(1)}/1 · wallet similarity ${similarityScore.toFixed(1)}/1 · size uniformity ${varianceScore.toFixed(1)}/1`
  );
  return { score: totalScore, notes };
}

function evaluateTimingClusterScore(timestamps: number[]): number {
  const windowThresholds = [30, 60]; // seconds
  let bestStreak = 0;
  let start = 0;
  for (let i = 0; i < timestamps.length; i++) {
    while (timestamps[i] - timestamps[start] > windowThresholds[1]) {
      start++;
    }
    bestStreak = Math.max(bestStreak, i - start + 1);
  }

  if (bestStreak >= 7) return 1;
  if (bestStreak >= 4) {
    if (timestamps[3] - timestamps[0] <= windowThresholds[0]) {
      return 0.75;
    }
    return 0.5;
  }
  return 0;
}

function evaluateWalletSimilarity(buys: BuyTransaction[]): number {
  const counts = new Map<string, number>();
  for (const buy of buys) {
    counts.set(buy.wallet, (counts.get(buy.wallet) || 0) + 1);
  }
  const values = Array.from(counts.values());
  if (values.length === 0) return 0;
  const mean = values.reduce((sum, val) => sum + val, 0) / values.length;
  if (mean === 0) return 0;
  const deviation = Math.sqrt(
    values.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / values.length
  );
  const cv = deviation / mean;
  if (cv <= 0.4) return 1;
  if (cv <= 0.6) return 0.5;
  return 0;
}

function evaluateAmountVariance(buys: BuyTransaction[]): number {
  const amounts = buys.map((buy) => buy.amount).filter((a) => a > 0);
  if (amounts.length === 0) return 0;
  const mean = amounts.reduce((sum, val) => sum + val, 0) / amounts.length;
  if (mean === 0) return 0;
  const deviation = Math.sqrt(
    amounts.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / amounts.length
  );
  const ratio = deviation / mean;
  if (ratio <= 0.2) return 1;
  if (ratio <= 0.4) return 0.5;
  return 0;
}

async function getWalletSolBalance(
  connection: Connection,
  wallet: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<number> {
  try {
    const lamports = await runRpc(() => connection.getBalance(wallet));
    return lamports / 1e9;
  } catch {
    return 0;
  }
}

async function getTokenBalance(
  connection: Connection,
  tokenMint: PublicKey,
  wallet: string,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<number> {
  try {
    const tokenAccounts = await runRpc(() =>
      connection.getParsedTokenAccountsByOwner(new PublicKey(wallet), { mint: tokenMint })
    );
    return tokenAccounts.value.reduce((sum, acc) => {
      const amount = Number(acc.account.data.parsed?.info?.tokenAmount?.uiAmount || 0);
      return sum + amount;
    }, 0);
  } catch {
    return 0;
  }
}

async function getTokenBalanceSolscan(
  tokenMint: PublicKey,
  wallet: string
): Promise<number> {
  try {
    const solscanTokens = await fetchSolscanAccountTokens(wallet);
    if (!solscanTokens) return 0;
    const mintBase58 = tokenMint.toBase58();
    const entry = solscanTokens.find(
      (token) => token.tokenAddress?.toLowerCase() === mintBase58.toLowerCase()
    );
    if (!entry) return 0;
    const amount =
      Number(entry.amount || entry.tokenAmount?.amount || entry.tokenAmount?.uiAmount || 0) || 0;
    const decimals = entry.tokenAmount?.decimals ?? entry.decimals ?? 0;
    if (decimals) {
      return amount / Math.pow(10, decimals);
    }
    return amount;
  } catch {
    return 0;
  }
}

/**
 * Get wallet age in days
 */
async function getWalletAgeDays(
  connection: Connection,
  wallet: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<number> {
  try {
    const signatures = await runRpc(() =>
      connection.getSignaturesForAddress(wallet, { limit: 1 })
    );

    if (signatures.length > 0 && signatures[0].blockTime) {
      const firstTxTime = signatures[0].blockTime;
      const now = Math.floor(Date.now() / 1000);
      const ageSeconds = now - firstTxTime;
      return ageSeconds / 86400; // Convert to days
    }

    return 0; // New wallet
  } catch (error) {
    return 0;
  }
}
