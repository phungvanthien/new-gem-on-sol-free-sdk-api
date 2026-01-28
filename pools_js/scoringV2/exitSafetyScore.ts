import { Connection, PublicKey } from "@solana/web3.js";

interface ExitSafetyBrief {
  score: number;
  breakdown: {
    lpLock: number;
    lpOwnership: number;
    liquidityDepth: number;
    liquidityStability: number;
    sellRestrictions: number;
  };
  flags: string[];
}

export interface ExitSafetyInput {
  mint: string;
  poolAddress: string;
  poolOpenTime: number;
  lookbackMinutes?: number;
}

export interface ExitSafetyResult {
  score: number; // 0–7
  breakdown: ExitSafetyBrief["breakdown"];
  flags: string[];
  notes: string[];
}

const MAX_SCORE = 7;

async function fetchDexLiquidity(mint: string) {
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchBirdeyeLiquidity(mint: string) {
  try {
    const res = await fetch(`https://public-api.birdeye.so/v1/token/liquidity?token=${mint}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchBagsExitData(mint: string) {
  if (!process.env.BAGS_API_KEY) return null;
  try {
    const baseUrl = process.env.BAGS_BASE_URL || "https://public-api-v2.bags.fm";
    const res = await fetch(`${baseUrl}/analytics/exit-safety?token=${mint}`, {
      headers: {
        "X-API-Key": process.env.BAGS_API_KEY,
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchHeliusLpDetails(connection: Connection, poolAddress: string, runRpc: <T>(fn: () => Promise<T>) => Promise<T>) {
  try {
    const accountInfo = await runRpc(() => connection.getAccountInfo(new PublicKey(poolAddress), "confirmed"));
    if (!accountInfo || !accountInfo.data) return null;
    const parsed = await runRpc(() => connection.getParsedAccountInfo(new PublicKey(poolAddress), "confirmed"));
    if (!parsed.value) return null;
    const mintAuthority = (parsed.value.data as any)?.parsed?.info?.mintAuthority || null;
    const lpHolders = await connection.getTokenLargestAccounts(new PublicKey(poolAddress));
    const ledger = lpHolders.value.map((h) => ({ address: h.address.toBase58(), amount: h.uiAmount || 0 }));
    return { mintAuthority, lpHolders: ledger };
  } catch {
    return null;
  }
}

function scoreLpLockStatus(flags: any, helState?: any): { score: number; flag?: string } {
  if (flags?.lpBurned || (helState?.mintAuthority === null)) {
    return { score: 2 };
  }
  if (flags?.lpLocked || helState?.mintAuthority) {
    return { score: 1, flag: "LP_PARTIAL_CONTROL" };
  }
  return { score: 0, flag: "LP_FULL_CONTROL" };
}

function scoreLpOwnership(holders: Array<{ address: string; amount: number }> | null, bags: any) {
  const total = holders?.reduce((acc, h) => acc + h.amount, 0) || 0;
  const top = holders?.slice(0, 1)[0]?.amount || 0;
  if (!holders || total === 0) return { score: 0, flag: "LP_OWNER_UNKNOWN" };
  if (top / total < 0.25) return { score: 1 };
  return { score: 0, flag: "LP_SINGLE_OWNER" };
}

function scoreLiquidityDepth(dex: any, birdeye: any) {
  const liquidity = dex?.pairs?.[0]?.liquidity?.usd || 0;
  const slippage = birdeye?.slippage ?? dex?.pairs?.[0]?.priceImpact ?? 100;
  if (liquidity >= 20000 && slippage < 2) return { score: 2 };
  if (liquidity >= 8000 && slippage < 5) return { score: 1, flag: "MODERATE_LIQUIDITY" };
  return { score: 0, flag: "THIN_LIQUIDITY" };
}

function scoreLiquidityStability(birdeye: any) {
  if (!birdeye) return { score: 0, flag: "NO_HISTORY" };
  const history = birdeye?.liquidityHistory || [];
  if (!history.length) return { score: 0, flag: "NO_HISTORY" };
  const latest = history.slice(-1)[0];
  const prev = history.slice(-3, -1).reduce((sum: number, item: any) => sum + (item?.liquidity || 0), 0) || 1;
  const change = prev ? (latest.liquidity - prev / 2) / (prev / 2) : 0;
  if (change >= 0) return { score: 1 };
  return { score: 0, flag: "LIQUIDITY_DROP" };
}

function scoreSellRestrictions(helDetails: any, bags: any) {
  if (bags?.sellFailures || helDetails?.sellFailures) return { score: 0, flag: "SELL_FAILURE" };
  return { score: 1 };
}

export async function analyzeExitSafety(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolOpenTime: number,
  lookbackMinutes = 10,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<ExitSafetyResult> {
  const notes: string[] = [];
  const flags: string[] = [];
  const breakdown = {
    lpLock: 0,
    lpOwnership: 0,
    liquidityDepth: 0,
    liquidityStability: 0,
    sellRestrictions: 0,
  };

  const dex = await fetchDexLiquidity(tokenMint.toBase58());
  const birdeye = await fetchBirdeyeLiquidity(tokenMint.toBase58());
  const bags = await fetchBagsExitData(tokenMint.toBase58());
  const helState = poolAddress ? await fetchHeliusLpDetails(connection, poolAddress, runRpc) : null;

  const lpLockRes = scoreLpLockStatus(bags?.lp, helState);
  breakdown.lpLock = lpLockRes.score;
  if (lpLockRes.flag) flags.push(lpLockRes.flag);

  const ownershipRes = scoreLpOwnership(helState?.lpHolders || null, bags);
  breakdown.lpOwnership = ownershipRes.score;
  if (ownershipRes.flag) flags.push(ownershipRes.flag);

  const depthRes = scoreLiquidityDepth(dex, birdeye);
  breakdown.liquidityDepth = depthRes.score;
  if (depthRes.flag) flags.push(depthRes.flag);

  const stabilityRes = scoreLiquidityStability(birdeye);
  breakdown.liquidityStability = stabilityRes.score;
  if (stabilityRes.flag) flags.push(stabilityRes.flag);

  const sellRes = scoreSellRestrictions(helState, bags);
  breakdown.sellRestrictions = sellRes.score;
  if (sellRes.flag) flags.push(sellRes.flag);

  const totalScore =
    breakdown.lpLock +
    breakdown.lpOwnership +
    breakdown.liquidityDepth +
    breakdown.liquidityStability +
    breakdown.sellRestrictions;

  notes.push(`🧮 Exit safety breakdown: ${Object.entries(breakdown).map(([k, v]) => `${k}=${v}`).join(", ")}`);

  return {
    score: Math.min(Math.max(totalScore, 0), MAX_SCORE),
    breakdown,
    flags,
    notes,
  };
}
