import { fetchSolscanTokenMeta } from "./solscanClient.js";

type DexScreenerToken = {
  priceUsd: number;
  liquidityUsd: number;
  volume24hUsd: number;
  pairCreatedAt?: number;
};

const DEXSCREENER_CACHE_MS = parseInt(process.env.DEXSCREENER_CACHE_MS || "90000", 10);
const dexScreenerCache = new Map<string, { ts: number; data: DexScreenerToken | null }>();

async function fetchDexScreenerData(mint: string): Promise<DexScreenerToken | null> {
  const cached = dexScreenerCache.get(mint);
  const now = Date.now();
  if (cached && now - cached.ts < DEXSCREENER_CACHE_MS) {
    return cached.data;
  }

  try {
    const url = `https://api.dexscreener.com/latest/dex/tokens/${mint}`;
    const res = await fetch(url);
    if (!res.ok) {
      dexScreenerCache.set(mint, { ts: now, data: null });
      return null;
    }
    const body = await res.json();
    if (!body?.pairs?.length) {
      dexScreenerCache.set(mint, { ts: now, data: null });
      return null;
    }
    const pair = body.pairs.find(
      (p: any) => ["raydium", "meteora", "orca", "pumpswap", "pumpfun"].includes((p.dexId || "").toString().toLowerCase())
    ) || body.pairs[0];
    const data: DexScreenerToken = {
      priceUsd: Number(pair.priceUsd) || 0,
      liquidityUsd: Number(pair.liquidity?.usd) || 0,
      volume24hUsd: Number(pair.volume?.h24) || 0,
      pairCreatedAt: pair.pairCreatedAt,
    };
    dexScreenerCache.set(mint, { ts: now, data });
    return data;
  } catch {
    dexScreenerCache.set(mint, { ts: now, data: null });
    return null;
  }
}

async function fetchSupply(mint: string): Promise<number | undefined> {
  const meta = await fetchSolscanTokenMeta(mint);
  if (!meta) return undefined;
  const rawSupply = Number(meta.total_supply ?? meta.supply ?? 0);
  if (!rawSupply || rawSupply <= 0) return undefined;
  const decimals = Number((meta.decimals ?? meta.tokenDecimals ?? meta.tokenDecimal) || 0);
  if (decimals > 0) {
    return rawSupply / Math.pow(10, decimals);
  }
  return rawSupply;
}

export async function fetchMarketMetrics(mint: string): Promise<{
  priceUsd?: number;
  liquidityUsd?: number;
  marketCapUsd?: number;
  supply?: number;
}> {
  const metrics: { priceUsd?: number; liquidityUsd?: number; marketCapUsd?: number; supply?: number } = {};
  const [dexData, supply] = await Promise.all([fetchDexScreenerData(mint), fetchSupply(mint)]);
  if (dexData) {
    metrics.priceUsd = dexData.priceUsd || undefined;
    metrics.liquidityUsd = dexData.liquidityUsd || undefined;
    if (supply) {
      metrics.marketCapUsd = dexData.priceUsd * supply;
    }
  }
  if (supply) metrics.supply = supply;
  return metrics;
}
