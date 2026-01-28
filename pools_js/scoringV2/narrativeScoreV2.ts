import { Connection, PublicKey } from "@solana/web3.js";

export interface NarrativeInput {
  mint: string;
  poolAddress: string;
  poolOpenTime: number;
}

export interface NarrativeResult {
  score: number; // 0–6
  category: string | null;
  breakdown: {
    classification: number;
    walletAlignment: number;
    marketStructure: number;
    sustainability: number;
  };
  flags: string[];
  notes: string[];
}

async function fetchBagsNarrative(mint: string) {
  if (!process.env.BAGS_API_KEY) return null;
  try {
    const baseUrl = process.env.BAGS_BASE_URL || "https://public-api-v2.bags.fm";
    const res = await fetch(`${baseUrl}/analytics/narrative?token=${mint}`, {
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

async function fetchDexMetadata(mint: string) {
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

async function fetchBirdeyeMomentum(mint: string) {
  try {
    const res = await fetch(`https://public-api.birdeye.so/v1/token/category-momentum?token=${mint}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchHeliusWalletFlags(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: string,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
) {
  const sigs = await runRpc(() =>
    connection.getSignaturesForAddress(new PublicKey(poolAddress), { limit: 100 })
  );
  if (!sigs || sigs.length === 0) return [];
  const wallets = new Set<string>();
  for (const sig of sigs) {
    const tx = await runRpc(() => connection.getTransaction(sig.signature, { commitment: "confirmed" }));
    if (tx?.transaction?.message?.accountKeys) {
      wallets.add(tx.transaction.message.accountKeys[0].toBase58());
    }
  }
  return Array.from(wallets);
}

function scoreClassification(bags: any) {
  if (!bags) return { score: 0, category: null, flag: "unclear_narrative" };
  const category = bags.category;
  if (bags.confidence >= 0.8) return { score: 2, category };
  if (bags.confidence >= 0.4) return { score: 1, category };
  return { score: 0, category, flag: "weak_narrative" };
}

function scoreWalletAlignment(bags: any, walletCount: number) {
  if (!bags) return { score: 1, flag: "no_bags_wallet_data" };
  const aligned = bags.walletAlignment ?? 0;
  if (aligned >= 0.7 && walletCount >= 3) return { score: 2 };
  if (aligned >= 0.4) return { score: 1, flag: "partial_alignment" };
  return { score: 0, flag: "wallet_mismatch" };
}

function scoreMarketStructure(dex: any, birdeye: any) {
  const liquidity = dex?.pairs?.[0]?.liquidity?.usd || 0;
  const priceChange = birdeye?.priceDeltaPercent ?? dex?.pairs?.[0]?.priceChange24h;
  if (liquidity > 20000 && priceChange > 0) return { score: 1 };
  if (liquidity > 8000) return { score: 0, flag: "thin_liquidity" };
  return { score: 0, flag: "abnormal_structure" };
}

function scoreSustainability(birdeye: any) {
  const trend = birdeye?.categoryTrend ?? 0;
  if (trend >= 0.5) return { score: 1 };
  return { score: 0, flag: "fading_narrative" };
}

export async function analyzeNarrativeV2(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: string,
  poolOpenTime: number,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<NarrativeResult> {
  const bags = await fetchBagsNarrative(tokenMint.toBase58());
  const dex = await fetchDexMetadata(tokenMint.toBase58());
  const birdeye = await fetchBirdeyeMomentum(tokenMint.toBase58());
  const wallets = await fetchHeliusWalletFlags(connection, tokenMint, poolAddress, runRpc);

  const classification = scoreClassification(bags);
  const walletAlignment = scoreWalletAlignment(bags, wallets.length);
  const structure = scoreMarketStructure(dex, birdeye);
  const sustainability = scoreSustainability(birdeye);

  const total = classification.score + walletAlignment.score + structure.score + sustainability.score;
  const notes = [
    `Classification: ${classification.category || "unknown"}`,
    `Wallet alignment score: ${walletAlignment.score}`,
    `Structure score: ${structure.score}`,
    `Sustainability score: ${sustainability.score}`,
  ];
  const flags = [];
  if (classification.flag) flags.push(classification.flag);
  if (walletAlignment.flag) flags.push(walletAlignment.flag);
  if (structure.flag) flags.push(structure.flag);
  if (sustainability.flag) flags.push(sustainability.flag);

  return {
    score: Math.min(Math.max(total, 0), 6),
    category: classification.category,
    breakdown: {
      classification: classification.score,
      walletAlignment: walletAlignment.score,
      marketStructure: structure.score,
      sustainability: sustainability.score,
    },
    flags,
    notes,
  };
}
/**
 * Narrative & Meme Heuristic Module V2 (7 points)
 * Enhanced version without social APIs
 */

