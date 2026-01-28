import { Connection, PublicKey } from "@solana/web3.js";
import type { DevReputationResult } from "./devReputationScore.js";
import { Connection, PublicKey } from "@solana/web3.js";
import { fetchRugCheck } from "./antiRugV2.js";
import StateService from "../../bags-sdk-repo/src/services/state.ts";
import { Config } from "../utils.js";
import type { TokenLaunchCreator } from "../../bags-sdk-repo/src/types/api.js";

const DEXSCREENER_BASE_URL = process.env.DEXSCREENER_BASE_URL || "https://api.dexscreener.com";
const bagsService = createBagsService();
const bagsCreatorsCache = new Map<string, TokenLaunchCreator[]>();

export interface DevReputationResult {
  score: number; // 0-10
  breakdown: {
    identity: number;
    history: number;
    trading: number;
    liquidity: number;
  };
  notes: string[];
  flags: string[];
  status: "EARLY" | "OK";
}

const EARLY_WINDOW_MS = 5 * 60 * 1000;

export async function analyzeDevReputation(
  connection: Connection,
  deployerWallet: string,
  tokenMint: PublicKey,
  poolCreationTime: number | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>,
  creatorWallets: string[] = []
): Promise<DevReputationResult> {
  const breakdown = {
    identity: 0,
    history: 0,
    trading: 0,
    liquidity: 0,
  };
  const notes: string[] = [];
  const flags: string[] = [];
  const status =
    poolCreationTime && Date.now() - poolCreationTime * 1000 < EARLY_WINDOW_MS ? "EARLY" : "OK";

  try {
    const identityResult = scoreDevIdentity(creatorWallets);
    breakdown.identity = identityResult.score;
    notes.push(...identityResult.notes);
    flags.push(...identityResult.flags);

    const historyResult = await scoreLaunchOutcomes(tokenMint);
    breakdown.history = historyResult.score;
    notes.push(...historyResult.notes);
    if (historyResult.flag) flags.push(historyResult.flag);

    const tradingResult = await scoreDevTrading(connection, tokenMint, creatorWallets, runRpc);
    breakdown.trading = tradingResult.score;
    notes.push(...tradingResult.notes);
    if (tradingResult.flag) flags.push(tradingResult.flag);

    const liquidityResult = await scoreDevLiquidity(connection, tokenMint, runRpc);
    breakdown.liquidity = liquidityResult.score;
    notes.push(...liquidityResult.notes);
    if (liquidityResult.flag) flags.push(liquidityResult.flag);
  } catch (error: any) {
    notes.push(`⚠️ Dev reputation analysis error: ${error?.message || "Unknown"}`);
  }

  const raw = clamp(
    breakdown.identity + breakdown.history + breakdown.trading + breakdown.liquidity,
    0,
    10
  );
  const minScore = Config.DEV_REPUTATION_MIN_SCORE ?? 2;
  const total = Math.max(raw, minScore);

  return {
    score: total,
    breakdown,
    notes,
    flags,
    status,
  };
}

function scoreDevIdentity(creatorWallets: string[]): { score: number; notes: string[]; flags: string[] } {
  let score = 0;
  const notes: string[] = [];
  const flags: string[] = [];

  if (creatorWallets.length > 0) {
    score += 1;
    notes.push(`✅ Dev identity resolved (${creatorWallets.length} creator wallet${creatorWallets.length > 1 ? "s" : ""})`);
  } else {
    notes.push("⚠️ Dev identity unknown (no creator wallet metadata)");
  }

  const launches = Math.max(1, creatorWallets.length);
  if (launches === 1) {
    score += 2;
    notes.push("✅ Launch count: 1 (first-time deployer)");
  } else if (launches <= 3) {
    score += 1;
    notes.push(`⚠️ Launch count: ${launches} (short history)`);
  } else if (launches > 10) {
    score -= 1;
    notes.push(`❌ Launch count: ${launches} (serial launcher)`);
    flags.push("SERIAL_LAUNCHER");
  } else {
    notes.push(`⚠️ Launch count: ${launches}`);
  }

  const hasFlaggedLaunch = false;
  if (!hasFlaggedLaunch) {
    score += 1;
    notes.push("✅ No flagged launches (data unavailable)");
  }

  return { score: clamp(score, 0, 4), notes, flags };
}

async function scoreLaunchOutcomes(tokenMint: PublicKey): Promise<{ score: number; notes: string[]; flag?: string }> {
  const notes: string[] = [];

  if (!tokenMint) {
    notes.push("⚠️ Launch history: deployer wallet missing");
    return { score: 1, notes };
  }
  const creators = await fetchBagsCreators(tokenMint);
  if (creators.length > 0) {
    notes.push(`✅ Bags launch record: ${creators.length} creator wallet${creators.length > 1 ? "s" : ""}`);
    return { score: 3, notes };
  }

  const pairData = await fetchDexScreenerPair(tokenMint);
  if (!pairData || !pairData.pair) {
    notes.push("⚠️ Launch history: DexScreener data unavailable");
    return { score: 1, notes };
  }

  const pair = pairData.pair;
  const priceUsd = Number(pair.priceUsd || 0);
  const priceChange = Number(pair.priceChange?.priceChange || pair.priceChange?.percent || 0);
  let score = 1;
  if (priceUsd >= 0.2) {
    score = 3;
  } else if (priceUsd >= 0.1) {
    score = 2;
  }
  const notesParts = [
    `ℹ️ DexScreener fallback price: ${priceUsd.toFixed(6)} USD`,
    `24h change: ${priceChange.toFixed(2)}%`,
  ];
  notes.push(notesParts.join(" | "));

  const rugFlag = pair.rugPossible || pair.rugFlag || pair.isRug;
  if (rugFlag) {
    notes.push("❌ DexScreener flagged potential rug");
    return { score: 0, notes, flag: "PREVIOUS_RUG" };
  }

  return { score, notes };
}

async function scoreDevTrading(
  connection: Connection,
  tokenMint: PublicKey,
  creatorWallets: string[],
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  const notes: string[] = [];

  if (creatorWallets.length === 0) {
    notes.push("⚠️ Trading behavior: no creator wallets to evaluate");
    return { score: 1, notes };
  }

  let holdingCount = 0;
  for (const wallet of creatorWallets) {
    try {
      const balance = await getCreatorTokenBalance(connection, wallet, tokenMint, runRpc);
      if (balance > 0) holdingCount++;
    } catch {
      // ignore errors per wallet
    }
  }

  if (holdingCount === creatorWallets.length) {
    notes.push("✅ Trading: creators still holding (no early dump)");
    return { score: 2, notes };
  }

  if (holdingCount === 0) {
    notes.push("❌ Trading: creators dumped their positions");
    return { score: 0, notes, flag: "DEV_SOLD_EARLY" };
  }

  notes.push("⚠️ Trading: partial creator holdings remain");
  return { score: 1, notes, flag: "DEV_PARTIAL_HOLD" };
}

async function scoreDevLiquidity(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; notes: string[]; flag?: string }> {
  const notes: string[] = [];
  const rug = await fetchRugCheck(tokenMint.toBase58());
  if (!rug) {
    notes.push("⚠️ Liquidity: RugCheck data unavailable");
    return { score: 0, notes };
  }

  if (rug.lpBurned || rug.lpLocked) {
    notes.push("✅ Liquidity: LP burned/locked");
    return { score: 1, notes };
  }

  notes.push("❌ Liquidity: LP not burned or locked");
  return { score: 0, notes, flag: "LP_NOT_LOCKED" };
}

async function getCreatorTokenBalance(
  connection: Connection,
  wallet: string,
  tokenMint: PublicKey | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<number> {
  if (!tokenMint) return 0;
  const tokenAccounts = await runRpc(() =>
    connection.getParsedTokenAccountsByOwner(new PublicKey(wallet), {
      mint: tokenMint,
    })
  );
  return tokenAccounts.value.reduce(
    (sum, acc) => sum + Number(acc.account.data.parsed?.info?.tokenAmount?.uiAmount || 0),
    0
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

async function fetchBagsCreators(tokenMint: PublicKey): Promise<TokenLaunchCreator[]> {
  const key = tokenMint.toBase58();
  if (bagsCreatorsCache.has(key)) return bagsCreatorsCache.get(key)!;
  if (!bagsService) return [];
  try {
    const creators = await bagsService.getTokenCreators(tokenMint);
    bagsCreatorsCache.set(key, creators);
    return creators;
  } catch {
    return [];
  }
}

async function fetchDexScreenerPair(tokenMint: PublicKey): Promise<any | null> {
  try {
    const res = await fetch(`${DEXSCREENER_BASE_URL}/latest/dex/pairs/solana/${tokenMint.toBase58()}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function createBagsService(): StateService | null {
  if (!process.env.BAGS_API_KEY) return null;
  const rpc = process.env.RPC_CONNECTION || "https://api.mainnet-beta.solana.com";
  try {
    return new StateService(process.env.BAGS_API_KEY, new Connection(rpc));
  } catch {
    return null;
  }
}
