import { Connection, PublicKey } from "@solana/web3.js";

export interface HolderCurveInput {
  mint: string;
  poolAddress: string;
  poolOpenTime: number;
  lookbackMinutes?: number;
}

export interface HolderCurveResult {
  score: number; // 0–9
  breakdown: {
    topHolderConcentration: number;
    whaleClustering: number;
    holderGrowth: number;
    freshWalletRatio: number;
    devExposure: number;
  };
  flags: string[];
  notes: string[];
}

interface BagsHolderData {
  clusters?: { size: number; weight: number }[];
  whaleScore?: number;
  farmy?: boolean;
  freshPercent?: number;
  hasDevClusters?: boolean;
}

async function fetchDexScreenerHolders(mint: string) {
  try {
    const url = `https://api.dexscreener.com/latest/dex/tokens/${mint}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchBirdeyeHolders(mint: string) {
  try {
    const url = `https://public-api.birdeye.so/v1/token/holders?token=${mint}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchBagsHolderData(mint: string) {
  if (!process.env.BAGS_API_KEY) return null;
  try {
    const url = `${process.env.BAGS_BASE_URL || "https://public-api-v2.bags.fm"}/analytics/holder-curve?token=${mint}`;
    const res = await fetch(url, {
      headers: {
        "X-API-Key": process.env.BAGS_API_KEY,
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data as BagsHolderData;
  } catch {
    return null;
  }
}

async function fetchHeliusTransfers(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: string,
  lookbackMinutes: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
) {
  const sigs = await runRpc(() =>
    connection.getSignaturesForAddress(new PublicKey(poolAddress), {
      limit: 200,
    })
  );
  const cutoff = Math.floor(Date.now() / 1000) - lookbackMinutes * 60;
  const transfers: Array<{
    signer: string;
    blockTime?: number;
    isBuy: boolean;
  }> = [];
  for (const sig of sigs || []) {
    if (!sig.blockTime || sig.blockTime < cutoff) continue;
    const tx = await runRpc(() => connection.getTransaction(sig.signature, { commitment: "confirmed" }));
    if (!tx?.meta?.innerInstructions && !tx?.meta?.preTokenBalances) continue;
    const signer = tx.transaction.message.accountKeys[0].toBase58();
    const isBuy = tx.meta?.preTokenBalances?.length < tx.meta?.postTokenBalances?.length;
    transfers.push({ signer, blockTime: sig.blockTime, isBuy: Boolean(isBuy) });
  }
  return transfers;
}

function scoreTopHolderConcentration(holders: any[]): { score: number; flag?: string } {
  if (!holders || holders.length === 0) return { score: 0, flag: "NO_HOLDER_DATA" };
  const top5 = holders.slice(0, 5).reduce((sum, h) => sum + (h.percentage || 0), 0);
  if (top5 < 25) return { score: 3 };
  if (top5 < 40) return { score: 2 };
  if (top5 < 55) return { score: 1 };
  return { score: 0, flag: "HIGH_CONCENTRATION" };
}

function scoreWhaleClustering(data?: BagsHolderData) {
  if (!data) return { score: 1, flag: "NO_BAGS_DATA" };
  const clusters = data.clusters || [];
  const heavy = clusters.filter((c) => c.size >= 3).length;
  if (heavy === 0) return { score: 2 };
  if (heavy === 1) return { score: 1, flag: "MILD_CLUSTER" };
  return { score: 0, flag: "HEAVY_CLUSTER" };
}

function scoreHolderGrowth(
  birdeyeGrowth?: number,
  heliusGrowth?: number
): { score: number; flag?: string } {
  const growth = Math.max(birdeyeGrowth || 0, heliusGrowth || 0);
  if (growth >= 10) return { score: 2 };
  if (growth >= 4) return { score: 1, flag: "UNEVENTFUL_GROWTH" };
  return { score: 0, flag: "STAGNANT_HOLDERS" };
}

function scoreFreshWallets(data?: BagsHolderData, freshPct?: number) {
  const percent = data?.freshPercent ?? freshPct ?? 0;
  if (percent < 60) return { score: 1 };
  return { score: 0, flag: "MANY_FRESH_WALLETS" };
}

function scoreDevExposure(data?: BagsHolderData, mint?: string) {
  if (data?.hasDevClusters) return { score: 0, flag: "DEV_DOMINANCE" };
  return { score: 1 };
}

export async function analyzeHolderCurve(
  connection: Connection,
  input: HolderCurveInput,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<HolderCurveResult> {
  const lookback = input.lookbackMinutes ?? 15;
  const notes: string[] = [];
  const flags: string[] = [];
  const breakdown = {
    topHolderConcentration: 0,
    whaleClustering: 0,
    holderGrowth: 0,
    freshWalletRatio: 0,
    devExposure: 0,
  };

  const dexData = await fetchDexScreenerHolders(input.mint);
  const birdeyeData = await fetchBirdeyeHolders(input.mint);
  const bagsData = await fetchBagsHolderData(input.mint);

  const topHolderResult = scoreTopHolderConcentration(
    birdeyeData?.topHolders ||
      dexData?.pairs?.[0]?.topHolders ||
      []
  );
  breakdown.topHolderConcentration = topHolderResult.score;
  if (topHolderResult.flag) flags.push(topHolderResult.flag);

  const whaleResult = scoreWhaleClustering(bagsData);
  breakdown.whaleClustering = whaleResult.score;
  if (whaleResult.flag) flags.push(whaleResult.flag);

  const holderGrowthPoints = birdeyeData?.holderGrowthDelta ?? 0;
  const heliusTransfers = await fetchHeliusTransfers(
    connection,
    new PublicKey(input.mint),
    input.poolAddress,
    lookback,
    runRpc
  );
  const heliusGrowth =
    heliusTransfers.length > 0
      ? heliusTransfers.filter((t) => t.blockTime && t.blockTime >= input.poolOpenTime).length
      : 0;
  const growthResult = scoreHolderGrowth(holderGrowthPoints, heliusGrowth);
  breakdown.holderGrowth = growthResult.score;
  if (growthResult.flag) flags.push(growthResult.flag);

  const freshResult = scoreFreshWallets(bagsData, heliusTransfers.length ? (heliusTransfers.filter((t) => !t.signer).length / heliusTransfers.length) * 100 : undefined);
  breakdown.freshWalletRatio = freshResult.score;
  if (freshResult.flag) flags.push(freshResult.flag);

  const devResult = scoreDevExposure(bagsData, input.mint);
  breakdown.devExposure = devResult.score;
  if (devResult.flag) flags.push(devResult.flag);

  const totalScore =
    breakdown.topHolderConcentration +
    breakdown.whaleClustering +
    breakdown.holderGrowth +
    breakdown.freshWalletRatio +
    breakdown.devExposure;

  notes.push(
    `🧮 Holder curve breakdown: ${Object.entries(breakdown)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`
  );

  return {
    score: Math.min(Math.max(totalScore, 0), 9),
    breakdown,
    notes,
    flags,
  };
}
