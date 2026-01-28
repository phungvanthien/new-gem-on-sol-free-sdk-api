/**
 * On-chain Early Traction Module V2 (15 points)
 * Enhanced version with volume/market cap ratio and wash trading detection
 */

import { Connection, PublicKey } from "@solana/web3.js";

type BirdeyeToken = {
  priceUsd: number;
  liquidityUsd: number;
  volume1h: number;
  volume6h: number;
  volume24h: number;
  buys1h: number;
  sells1h: number;
};

type DexScreenerToken = {
  priceUsd: number;
  liquidityUsd: number;
  volume1h: number;
  volume6h: number;
  volume24h: number;
  buys1h: number;
  sells1h: number;
  pairCreatedAt?: number;
};

const BIRDEYE_ENABLED = (process.env.BIRDEYE_ENABLED || "1") !== "0";
const BIRDEYE_API_KEY = process.env.BIRDEYE_API_KEY || "";
const BIRDEYE_CACHE_MS = parseInt(process.env.BIRDEYE_CACHE_MS || "90000", 10);
const BIRDEYE_MIN_INTERVAL_MS = parseInt(process.env.BIRDEYE_MIN_INTERVAL_MS || "1000", 10);
const birdeyeCache = new Map<string, { ts: number; data: BirdeyeToken | null }>();
let lastBirdeyeCallAt = 0;

const DEXSCREENER_CACHE_MS = parseInt(process.env.DEXSCREENER_CACHE_MS || "90000", 10);
const dexScreenerCache = new Map<string, { ts: number; data: DexScreenerToken | null }>();

async function rateLimitBirdeye(): Promise<void> {
  const now = Date.now();
  const waitMs = Math.max(0, BIRDEYE_MIN_INTERVAL_MS - (now - lastBirdeyeCallAt));
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastBirdeyeCallAt = Date.now();
}

async function fetchBirdeyeToken(mint: string): Promise<BirdeyeToken | null> {
  if (!BIRDEYE_ENABLED || !BIRDEYE_API_KEY) return null;
  const cached = birdeyeCache.get(mint);
  const now = Date.now();
  if (cached && now - cached.ts < BIRDEYE_CACHE_MS) return cached.data;

  try {
    await rateLimitBirdeye();
    if (process.env.DEBUG_LOGS === "1") {
      console.log(`🔎 [Birdeye] Fetching token data for ${mint.slice(0, 8)}...`);
    }
    const url = `https://public-api.birdeye.so/defi/token_overview?address=${mint}`;
    const res = await fetch(url, {
      headers: {
        accept: "application/json",
        "x-chain": "solana",
        "X-API-KEY": BIRDEYE_API_KEY,
      },
    });
    if (!res.ok) {
      birdeyeCache.set(mint, { ts: now, data: null });
      if (process.env.DEBUG_LOGS === "1") {
        console.log(`⚠️ [Birdeye] Non-OK response (${res.status}) for ${mint.slice(0, 8)}...`);
      }
      return null;
    }
    const json = await res.json();
    const data = json?.data || json;

    const parsed: BirdeyeToken = {
      priceUsd: Number(data?.price ?? data?.priceUsd ?? 0) || 0,
      liquidityUsd: Number(data?.liquidity ?? data?.liquidityUsd ?? data?.liquidity?.usd ?? 0) || 0,
      volume1h: Number(data?.v1h ?? data?.volume1h ?? data?.volume?.h1 ?? 0) || 0,
      volume6h: Number(data?.v6h ?? data?.volume6h ?? data?.volume?.h6 ?? 0) || 0,
      volume24h: Number(data?.v24h ?? data?.volume24h ?? data?.volume?.h24 ?? 0) || 0,
      buys1h: Number(data?.buys1h ?? data?.txns?.h1?.buys ?? 0) || 0,
      sells1h: Number(data?.sells1h ?? data?.txns?.h1?.sells ?? 0) || 0,
    };

    birdeyeCache.set(mint, { ts: now, data: parsed });
    if (process.env.DEBUG_LOGS === "1") {
      console.log(`✅ [Birdeye] ${mint.slice(0, 8)}... liq=$${parsed.liquidityUsd.toFixed(0)}, vol1h=$${parsed.volume1h.toFixed(0)}, buys=${parsed.buys1h}, sells=${parsed.sells1h}`);
    }
    return parsed;
  } catch {
    birdeyeCache.set(mint, { ts: now, data: null });
    if (process.env.DEBUG_LOGS === "1") {
      console.log(`⚠️ [Birdeye] Fetch failed for ${mint.slice(0, 8)}...`);
    }
    return null;
  }
}

async function fetchDexScreenerToken(mint: string): Promise<DexScreenerToken | null> {
  const cached = dexScreenerCache.get(mint);
  const now = Date.now();
  if (cached && now - cached.ts < DEXSCREENER_CACHE_MS) return cached.data;

  try {
    if (process.env.DEBUG_LOGS === "1") {
      console.log(`🔎 [DexScreener] Fetching token data for ${mint.slice(0, 8)}...`);
    }
    const url = `https://api.dexscreener.com/latest/dex/tokens/${mint}`;
    const res = await fetch(url);
    if (!res.ok) {
      dexScreenerCache.set(mint, { ts: now, data: null });
      if (process.env.DEBUG_LOGS === "1") {
        console.log(`⚠️ [DexScreener] Non-OK response (${res.status}) for ${mint.slice(0, 8)}...`);
      }
      return null;
    }
    const data = await res.json();
    if (!data?.pairs?.length) {
      dexScreenerCache.set(mint, { ts: now, data: null });
      if (process.env.DEBUG_LOGS === "1") {
        console.log(`⚠️ [DexScreener] No pairs for ${mint.slice(0, 8)}...`);
      }
      return null;
    }

    const pair =
      data.pairs.find(
        (p: any) =>
          p.chainId === "solana" &&
          ["raydium", "meteora", "orca", "pumpswap", "pumpfun"].includes(String(p.dexId || "").toLowerCase())
      ) || data.pairs[0];

    const parsed: DexScreenerToken = {
      priceUsd: Number(pair.priceUsd) || 0,
      liquidityUsd: Number(pair.liquidity?.usd) || 0,
      volume1h: Number(pair.volume?.h1) || 0,
      volume6h: Number(pair.volume?.h6) || 0,
      volume24h: Number(pair.volume?.h24) || 0,
      buys1h: Number(pair.txns?.h1?.buys) || 0,
      sells1h: Number(pair.txns?.h1?.sells) || 0,
      pairCreatedAt: pair.pairCreatedAt,
    };

    dexScreenerCache.set(mint, { ts: now, data: parsed });
    if (process.env.DEBUG_LOGS === "1") {
      console.log(`✅ [DexScreener] ${mint.slice(0, 8)}... liq=$${parsed.liquidityUsd.toFixed(0)}, vol1h=$${parsed.volume1h.toFixed(0)}, buys=${parsed.buys1h}, sells=${parsed.sells1h}`);
    }
    return parsed;
  } catch {
    dexScreenerCache.set(mint, { ts: now, data: null });
    if (process.env.DEBUG_LOGS === "1") {
      console.log(`⚠️ [DexScreener] Fetch failed for ${mint.slice(0, 8)}...`);
    }
    return null;
  }
}

export interface EarlyTractionV2Result {
  score: number; // 0-15
  notes: string[];
  flags: string[];
}

/**
 * Analyze early traction with enhanced metrics
 */
export async function analyzeEarlyTractionV2(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  quoteValue: number, // Liquidity in SOL
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<EarlyTractionV2Result> {
  const result: EarlyTractionV2Result = {
    score: 0,
    notes: [],
    flags: [],
  };

  if (!poolCreationTime) {
    result.notes.push('⚠️ Pool creation time unknown');
    return result;
  }

  try {
    const now = Math.floor(Date.now() / 1000);
    const poolAge = now - poolCreationTime;
    const poolAgeHours = poolAge / 3600;

    if (poolAgeHours > 6) {
      result.notes.push(`⚠️ Pool age: ${poolAgeHours.toFixed(1)}h (beyond 6h window)`);
      return result;
    }

    // [1] Volume / Market Cap Ratio (5 points)
    const volumeRatio = await analyzeVolumeMarketCapRatio(connection, tokenMint, quoteValue, runRpc);
    result.score += volumeRatio.score;
    result.notes.push(...volumeRatio.notes);
    if (volumeRatio.flag) result.flags.push(volumeRatio.flag);

    // [2] Holder Growth Rate (4 points)
    const holderGrowth = await analyzeHolderGrowth(connection, tokenMint, poolCreationTime, runRpc);
    result.score += holderGrowth.score;
    result.notes.push(...holderGrowth.notes);
    if (holderGrowth.flag) result.flags.push(volumeRatio.flag);

    // [3] Transaction Velocity (3 points)
    const txVelocity = await analyzeTransactionVelocity(connection, tokenMint, poolCreationTime, runRpc);
    result.score += txVelocity.score;
    result.notes.push(...txVelocity.notes);

    // [4] Unique Buyers (2 points)
    const uniqueBuyers = await analyzeUniqueBuyers(connection, tokenMint, poolCreationTime, runRpc);
    result.score += uniqueBuyers.score;
    result.notes.push(...uniqueBuyers.notes);

    // [5] Wash Trading Detection (1 point penalty)
    const washTrading = detectWashTrading(holderGrowth, volumeRatio);
    if (washTrading.detected) {
      result.score = Math.max(0, result.score - 1);
      result.notes.push(washTrading.note);
      result.flags.push('POSSIBLE_WASH_TRADING');
    }

  } catch (error: any) {
    result.notes.push(`⚠️ Early traction analysis error: ${error?.message || 'Unknown'}`);
  }

  return result;
}

/**
 * [1] Analyze Volume / Market Cap Ratio (5 points)
 * Target: 0.8-1.5 (healthy)
 */
async function analyzeVolumeMarketCapRatio(
  connection: Connection,
  tokenMint: PublicKey,
  quoteValue: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  let score = 0;
  const notes: string[] = [];

  try {
    // Prefer Birdeye to avoid overlapping with other APIs; fall back to DexScreener
    const be = await fetchBirdeyeToken(tokenMint.toBase58());
    if (be && be.liquidityUsd > 0) {
      let beScore = 0;
      const volume24h = be.volume24h || be.volume6h * 4 || be.volume1h * 24;

      // Liquidity thresholds (mapped to a max of 5 in this module)
      if (be.liquidityUsd > 10_000) beScore += 2;
      if (be.liquidityUsd > 50_000) beScore += 1;

      // Volume vs liquidity and buy pressure
      const volumeRatio = be.liquidityUsd > 0 ? be.volume1h / be.liquidityUsd : 0;
      if (volumeRatio > 0.8) beScore += 1;
      if (be.buys1h > be.sells1h * 1.5) beScore += 1;

      score = Math.min(5, beScore);
      notes.push(`📊 Birdeye: liq=$${be.liquidityUsd.toFixed(0)}, vol24h≈$${volume24h.toFixed(0)}, buys1h=${be.buys1h}, sells1h=${be.sells1h}`);
      notes.push(`✅ Volume/Liq score: ${score}/5 (Birdeye-confirmed)`);
      return { score, notes };
    }

    const ds = await fetchDexScreenerToken(tokenMint.toBase58());
    if (ds && ds.liquidityUsd > 0) {
      let dsScore = 0;
      const volume24h = ds.volume24h || ds.volume6h * 4 || ds.volume1h * 24;

      // Liquidity thresholds (mapped to a max of 5 in this module)
      if (ds.liquidityUsd > 10_000) dsScore += 2;
      if (ds.liquidityUsd > 50_000) dsScore += 1;

      // Volume vs liquidity and buy pressure
      const volumeRatio = ds.liquidityUsd > 0 ? ds.volume1h / ds.liquidityUsd : 0;
      if (volumeRatio > 0.8) dsScore += 1;
      if (ds.buys1h > ds.sells1h * 1.5) dsScore += 1;

      score = Math.min(5, dsScore);
      notes.push(`📊 DexScreener: liq=$${ds.liquidityUsd.toFixed(0)}, vol24h≈$${volume24h.toFixed(0)}, buys1h=${ds.buys1h}, sells1h=${ds.sells1h}`);
      notes.push(`✅ Volume/Liq score: ${score}/5 (DexScreener-confirmed)`);
      return { score, notes };
    }

    // Fallback: rough estimate when DexScreener data is unavailable
    const estimatedMarketCap = quoteValue * 2;
    const volume24h = 0;
    if (estimatedMarketCap > 0 && volume24h > 0) {
      const ratio = volume24h / estimatedMarketCap;
      if (ratio >= 0.8 && ratio <= 1.5) {
        score = 5;
        notes.push(`✅ Volume/MC ratio: ${ratio.toFixed(2)} (healthy)`);
      } else if (ratio >= 0.5 && ratio < 0.8) {
        score = 3;
        notes.push(`⚠️ Volume/MC ratio: ${ratio.toFixed(2)} (moderate)`);
      } else if (ratio > 1.5) {
        score = 2;
        notes.push(`⚠️ Volume/MC ratio: ${ratio.toFixed(2)} (high, possible manipulation)`);
      } else {
        score = 1;
        notes.push(`❌ Volume/MC ratio: ${ratio.toFixed(2)} (low liquidity)`);
      }
    } else {
      notes.push('⚠️ Volume ratio unavailable (DexScreener missing)');
    }

  } catch (error: any) {
    notes.push(`⚠️ Volume/MC analysis failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}

/**
 * [2] Analyze Holder Growth Rate (4 points)
 */
async function analyzeHolderGrowth(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  let score = 0;
  const notes: string[] = [];

  try {
    const largestAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, 'confirmed')
    );

    const currentHolders = largestAccounts.value.length;
    const holdersPerHour = currentHolders / (Math.max(1, (Date.now() / 1000 - poolCreationTime) / 3600));

    if (holdersPerHour >= 10) {
      score = 4;
      notes.push(`✅ Holder growth: ${holdersPerHour.toFixed(1)} holders/hour (strong)`);
    } else if (holdersPerHour >= 5) {
      score = 3;
      notes.push(`⚠️ Holder growth: ${holdersPerHour.toFixed(1)} holders/hour (moderate)`);
    } else if (holdersPerHour >= 2) {
      score = 2;
      notes.push(`⚠️ Holder growth: ${holdersPerHour.toFixed(1)} holders/hour (slow)`);
    } else {
      score = 1;
      notes.push(`❌ Holder growth: ${holdersPerHour.toFixed(1)} holders/hour (very slow)`);
      return { score, notes, flag: 'LOW_HOLDER_GROWTH' };
    }

  } catch (error: any) {
    notes.push(`⚠️ Holder growth analysis failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}

/**
 * [3] Analyze Transaction Velocity (3 points)
 */
async function analyzeTransactionVelocity(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[] }> {
  let score = 0;
  const notes: string[] = [];

  try {
    // Get recent signatures (simplified)
    const poolAge = (Date.now() / 1000) - poolCreationTime;
    const poolAgeHours = poolAge / 3600;
    
    // Estimate transactions per hour (would use actual tx count)
    const estimatedTxPerHour = 0; // Placeholder
    
    if (estimatedTxPerHour >= 50) {
      score = 3;
      notes.push(`✅ TX velocity: ${estimatedTxPerHour.toFixed(0)} tx/hour (high activity)`);
    } else if (estimatedTxPerHour >= 20) {
      score = 2;
      notes.push(`⚠️ TX velocity: ${estimatedTxPerHour.toFixed(0)} tx/hour (moderate)`);
    } else {
      score = 1;
      notes.push(`⚠️ TX velocity: ${estimatedTxPerHour.toFixed(0)} tx/hour (low)`);
    }

  } catch (error: any) {
    notes.push(`⚠️ TX velocity analysis failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}

/**
 * [4] Analyze Unique Buyers (2 points)
 */
async function analyzeUniqueBuyers(
  connection: Connection,
  tokenMint: PublicKey,
  poolCreationTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[] }> {
  let score = 0;
  const notes: string[] = [];

  try {
    const largestAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, 'confirmed')
    );

    const uniqueBuyers = largestAccounts.value.length;
    
    if (uniqueBuyers >= 20) {
      score = 2;
      notes.push(`✅ Unique buyers: ${uniqueBuyers} (good distribution)`);
    } else if (uniqueBuyers >= 10) {
      score = 1;
      notes.push(`⚠️ Unique buyers: ${uniqueBuyers} (moderate)`);
    } else {
      notes.push(`⚠️ Unique buyers: ${uniqueBuyers} (low)`);
    }

  } catch (error: any) {
    notes.push(`⚠️ Unique buyers analysis failed: ${error?.message || 'Unknown'}`);
  }

  return { score, notes };
}

/**
 * Detect wash trading (high volume, flat holders)
 */
function detectWashTrading(
  holderGrowth: { score: number; notes: string[] },
  volumeRatio: { score: number; notes: string[] }
): { detected: boolean; note: string } {
  // If volume is high but holder growth is low, possible wash trading
  if (volumeRatio.score >= 3 && holderGrowth.score <= 1) {
    return {
      detected: true,
      note: '⚠️ Possible wash trading: High volume but low holder growth'
    };
  }
  
  return { detected: false, note: '' };
}
