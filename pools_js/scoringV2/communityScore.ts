import { Connection, PublicKey } from "@solana/web3.js";
import { findTelegramChannel, fetchTelegramDataMTProto } from "./communityQualityV2.js";

export interface CommunityScoreInput {
  mint: string;
  poolAddress: string;
  poolOpenTime: number;
  lookbackMinutes?: number;
}

export interface CommunityScoreResult {
  score: number; // 0-7
  breakdown: {
    classification: number;
    walletBehavior: number;
    liquidityStructure: number;
    holderGrowth: number;
  };
  flags: string[];
  notes: string[];
}

async function fetchDexData(mint: string) {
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

async function fetchBirdeyeData(mint: string) {
  try {
    const res = await fetch(`https://public-api.birdeye.so/v1/token/holders?token=${mint}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchBagsCommunity(mint: string) {
  if (!process.env.BAGS_API_KEY) return null;
  try {
    const baseUrl = process.env.BAGS_BASE_URL || "https://public-api-v2.bags.fm";
    const res = await fetch(`${baseUrl}/analytics/community?token=${mint}`, {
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

async function fetchHeliusWallets(
  connection: Connection,
  poolAddress: string,
  lookbackMinutes: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
) {
  try {
    const sigs = await runRpc(() =>
      connection.getSignaturesForAddress(new PublicKey(poolAddress), {
        limit: 200,
      })
    );
    const cutoff = Math.floor(Date.now() / 1000) - lookbackMinutes * 60;
    const wallets = new Set<string>();
    for (const sig of sigs || []) {
      if (!sig.blockTime || sig.blockTime < cutoff) continue;
      const tx = await runRpc(() => connection.getTransaction(sig.signature, { commitment: "confirmed" }));
      if (!tx) continue;
      const signer = tx.transaction.message.accountKeys[0].toBase58();
      wallets.add(signer);
    }
    return wallets.size;
  } catch {
    return 0;
  }
}

function scoreClassification(bags: any, dex: any) {
  if (bags?.categoryConfidence >= 0.8) return { score: 2, flag: "strong_category" };
  if (bags?.categoryConfidence >= 0.4) return { score: 1, flag: "weak_category" };
  if (dex?.pairs?.[0]?.category) return { score: 1, flag: "dex_category" };
  return { score: 0, flag: "unclear_narrative" };
}

function scoreWalletBehavior(bags: any, walletCount: number) {
  if (bags?.walletQuality === "strong" && walletCount > 5) return { score: 2 };
  if (bags?.walletQuality === "mixed" && walletCount >= 3) return { score: 1, flag: "mixed_wallets" };
  if (walletCount === 0) return { score: 0, flag: "no_wallet_activity" };
  return { score: 0, flag: "weak_wallet_alignment" };
}

function scoreLiquidityStructure(dex: any, birdeye: any) {
  const liquidity = dex?.pairs?.[0]?.liquidity?.usd || 0;
  const txCount = dex?.pairs?.[0]?.txsCount || 0;
  const volume = birdeye?.volumeDelta || dex?.pairs?.[0]?.volume?.usd || 0;
  if (liquidity > 20000 && txCount > 20 && volume > 5000) return { score: 2 };
  if (liquidity > 8000 && txCount > 8) return { score: 1, flag: "moderate_structure" };
  return { score: 0, flag: "thin_structure" };
}

function scoreHolderGrowth(birdeye: any) {
  const trend = birdeye?.holderGrowthPercent ?? 0;
  if (trend >= 10) return { score: 1 };
  return { score: 0, flag: "flat_holders" };
}

export async function analyzeCommunityScore(
  connection: Connection,
  input: CommunityScoreInput,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<CommunityScoreResult> {
  const lookback = input.lookbackMinutes || 10;
  const notes: string[] = [];
  const flags: string[] = [];
  const dexData = await fetchDexData(input.mint);
  const birdeyeData = await fetchBirdeyeData(input.mint);
  const bagsData = await fetchBagsCommunity(input.mint);
  const walletCount = await fetchHeliusWallets(connection, input.poolAddress, lookback, runRpc);
  const tokenName = dexData?.pairs?.[0]?.baseToken?.name || "";
  const tokenSymbol = dexData?.pairs?.[0]?.baseToken?.symbol || "";
  const telegramUsername =
    (bagsData?.telegramUsername as string | undefined) ||
    (await findTelegramChannel(new PublicKey(input.mint), tokenName, tokenSymbol));
  let telegramData: ReturnType<typeof fetchTelegramDataMTProto> | null = null;
  if (telegramUsername) {
    telegramData = await fetchTelegramDataMTProto(telegramUsername);
  }

  let classification = scoreClassification(bagsData, dexData);
  let walletBehavior = scoreWalletBehavior(bagsData, walletCount);
  const liquidityStructure = scoreLiquidityStructure(dexData, birdeyeData);
  const holderGrowth = scoreHolderGrowth(birdeyeData);

  if (telegramData && telegramData.voiceChatSessions >= 2) {
    classification.score = Math.min(2, classification.score + 1);
    if (!classification.flag) classification.flag = "telegram_voice";
  }

  if (telegramData && telegramData.uniqueSenders > 4) {
    walletBehavior.score = Math.min(2, walletBehavior.score + 1);
    if (!walletBehavior.flag) walletBehavior.flag = "telegram_diverse";
  }

  if (classification.flag) flags.push(classification.flag);
  if (walletBehavior.flag) flags.push(walletBehavior.flag);
  if (liquidityStructure.flag) flags.push(liquidityStructure.flag);
  if (holderGrowth.flag) flags.push(holderGrowth.flag);

  notes.push(`wallets:${walletCount}, volume:${birdeyeData?.volumeDelta || 0}`);
  if (telegramData) {
    notes.push(`telegram voice:${telegramData.voiceChatSessions}, uniqueSenders:${telegramData.uniqueSenders}`);
  }

  const total = classification.score + walletBehavior.score + liquidityStructure.score + holderGrowth.score;

  return {
    score: Math.min(Math.max(total, 0), 7),
    breakdown: {
      classification: classification.score,
      walletBehavior: walletBehavior.score,
      liquidityStructure: liquidityStructure.score,
      holderGrowth: holderGrowth.score,
    },
    flags,
    notes,
  };
}
