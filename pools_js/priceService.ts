import { Config } from "./utils.js";
import { CoinGeckoClient } from "coingecko-api-v3";

const cgClient = new CoinGeckoClient({
  timeout: 10000,
  autoRetry: false,
});

const SOL_PRICE_TTL_MS = 5 * 60 * 1000;
let cachedSolUsd: number | null = null;
let cachedSolUsdAt = 0;
let solPriceInFlight: Promise<number | null> | null = null;

export async function getSolUsdPrice(): Promise<number | null> {
  const now = Date.now();
  if (cachedSolUsd != null && now - cachedSolUsdAt < SOL_PRICE_TTL_MS) {
    return cachedSolUsd;
  }

  if (solPriceInFlight) {
    return solPriceInFlight;
  }

  solPriceInFlight = (async () => {
    try {
      const price: any = await cgClient.simplePrice({
        vs_currencies: "usd",
        ids: "solana",
      });
      const usd = price?.solana?.usd;
      if (typeof usd === "number" && Number.isFinite(usd)) {
        cachedSolUsd = usd;
        cachedSolUsdAt = Date.now();
        return usd;
      }
      return cachedSolUsd;
    } catch {
      return cachedSolUsd;
    } finally {
      solPriceInFlight = null;
    }
  })();

  return solPriceInFlight;
}

type PriceSource = "Birdeye" | "DexScreener" | "FDV" | "Fallback";

interface DexPriceResponse {
  priceUsd?: number;
  fdv?: number;
}

async function fetchBirdeyePrice(tokenMint: string): Promise<number | null> {
  try {
    const url = `https://public-api.birdeye.so/v1/token/price?address=${tokenMint}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (Config.BIRDEYE_API_KEY) {
      headers["X-API-KEY"] = Config.BIRDEYE_API_KEY;
    }
    const response = await fetch(url, { headers });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.data?.value) {
      return Number(data.data.value);
    }
  } catch (error) {
    console.warn("⚠️ Birdeye fetch failed:", String(error));
  }
  return null;
}

async function fetchDexScreenerPrice(tokenMint: string): Promise<DexPriceResponse> {
  try {
    const url = `https://api.dexscreener.com/latest/dex/tokens/${tokenMint}`;
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return {};
    const data = await response.json();
    if (!data?.pairs?.length) return {};
    const bestPair = data.pairs
      .filter((p: any) => p.liquidity?.usd)
      .sort((a: any, b: any) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
    if (!bestPair) return {};
    return {
      priceUsd: bestPair.priceUsd ? Number(bestPair.priceUsd) : undefined,
      fdv: bestPair.fdv ? Number(bestPair.fdv) : undefined,
    };
  } catch (error) {
    console.warn("⚠️ DexScreener fetch failed:", String(error));
  }
  return {};
}

export interface TokenPriceData {
  priceUsd?: number;
  priceSol?: number;
  priceSource: PriceSource;
  solPriceUsd?: number | null;
}

export async function fetchTokenPriceData(
  tokenMint: string,
  options?: { supply?: number; marketCapUsd?: number }
): Promise<TokenPriceData> {
  const solPriceUsd = await getSolUsdPrice();
  let priceUsd: number | undefined;
  let priceSource: PriceSource = "Fallback";

  const birdeyePrice = await fetchBirdeyePrice(tokenMint);
  if (birdeyePrice) {
    priceUsd = birdeyePrice;
    priceSource = "Birdeye";
  } else {
    const dexInfo = await fetchDexScreenerPrice(tokenMint);
    if (dexInfo.priceUsd) {
      priceUsd = dexInfo.priceUsd;
      priceSource = "DexScreener";
    } else if (dexInfo.fdv && options?.supply) {
      const calc = dexInfo.fdv / options.supply;
      if (calc > 0 && Number.isFinite(calc)) {
        priceUsd = calc;
        priceSource = "FDV";
      }
    }
  }

  if (!priceUsd && options?.marketCapUsd && options?.supply) {
    const calc = options.marketCapUsd / options.supply;
    if (calc > 0 && Number.isFinite(calc)) {
      priceUsd = calc;
      priceSource = "FDV";
    }
  }

  const priceSol =
    typeof priceUsd === "number" && solPriceUsd
      ? priceUsd / solPriceUsd
      : undefined;

  return {
    priceUsd,
    priceSol,
    priceSource,
    solPriceUsd,
  };
}
