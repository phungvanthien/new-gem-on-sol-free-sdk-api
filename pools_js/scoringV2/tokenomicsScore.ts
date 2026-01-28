import { Connection, PublicKey } from "@solana/web3.js";

export interface TokenomicsResult {
  score: number; // 0–6
  breakdown: {
    authority: number;
    topConcentration: number;
    supplyDepth: number;
    liquidity: number;
  };
  flags: string[];
  notes: string[];
}

async function fetchBirdeyeTokenomics(mint: string) {
  try {
    const res = await fetch(`https://public-api.birdeye.so/v1/token/holders?token=${mint}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchDexScreenerToken(mint: string) {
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

async function fetchBagsTokenomics(mint: string) {
  if (!process.env.BAGS_API_KEY) return null;
  try {
    const baseUrl = process.env.BAGS_BASE_URL || "https://public-api-v2.bags.fm";
    const res = await fetch(`${baseUrl}/analytics/tokenomics?token=${mint}`, {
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

async function inspectMintAuthorities(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
) {
  const parsed = await runRpc(() => connection.getParsedAccountInfo(tokenMint, "confirmed"));
  const data: any = parsed.value?.data?.parsed?.info || {};
  return {
    mintAuthority: data.mintAuthority || null,
    freezeAuthority: data.freezeAuthority || null,
    supply: data.supply ? Number(data.supply) / Math.pow(10, data.decimals || 0) : null,
    decimals: data.decimals || 0,
  };
}

async function getTopHolderPercent(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
) {
  const accounts = await runRpc(() => connection.getTokenLargestAccounts(tokenMint, "confirmed"));
  const supplyInfo = await runRpc(() => connection.getTokenSupply(tokenMint, "confirmed"));
  const supply = Number(supplyInfo.value.uiAmount || supplyInfo.value.amount || 0);
  const top5 = accounts.value.slice(0, 5);
  const totalTop = top5.reduce((sum, acc) => sum + Number(acc.uiAmount || 0), 0);
  return supply > 0 ? (totalTop / supply) * 100 : 100;
}

export async function analyzeTokenomics(
  connection: Connection,
  tokenMint: PublicKey,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<TokenomicsResult> {
  const result: TokenomicsResult = {
    score: 0,
    breakdown: {
      authority: 0,
      topConcentration: 0,
      supplyDepth: 0,
      liquidity: 0,
    },
    flags: [],
    notes: [],
  };

  try {
    const [authorities, birdeye, dex, bags] = await Promise.all([
      inspectMintAuthorities(connection, tokenMint, runRpc),
      fetchBirdeyeTokenomics(tokenMint.toBase58()),
      fetchDexScreenerToken(tokenMint.toBase58()),
      fetchBagsTokenomics(tokenMint.toBase58()),
    ]);

    const authorityScore =
      (!authorities.mintAuthority && !authorities.freezeAuthority) ||
      (authorities.mintAuthority && authorities.mintAuthority.endsWith("11111111111111111111111111111111")) ||
      (authorities.freezeAuthority && authorities.freezeAuthority.endsWith("11111111111111111111111111111111"))
        ? 2
        : 1;
    result.breakdown.authority = authorityScore;
    result.notes.push(
      `Authority score ${authorityScore}/2 (mint: ${authorities.mintAuthority || "revoked"}, freeze: ${
        authorities.freezeAuthority || "revoked"
      })`
    );
    if (authorityScore === 1) result.flags.push("AUTHORITY_PARTIAL");
    if (authorityScore === 0) result.flags.push("AUTHORITY_CONTROLLED");

    const concentration =
      birdeye?.topHolders?.slice(0, 5).reduce((sum: number, holder: any) => sum + (holder.percentage || 0), 0) ||
      (await getTopHolderPercent(connection, tokenMint, runRpc));
    const topScore = concentration < 25 ? 2 : concentration < 40 ? 1 : 0;
    result.breakdown.topConcentration = topScore;
    result.notes.push(`Top holders cover ${concentration.toFixed(1)}%`);
    if (topScore === 0) result.flags.push("HIGH_TOP_CONCENTRATION");

    const fdv = Number(dex?.pairs?.[0]?.fdvUsd || dex?.pairs?.[0]?.fdv || 0);
    const supply = authorities.supply || 0;
    const supplyDepthScore = fdv && supply ? (supply * (dex?.pairs?.[0]?.priceUsd || 0)) / fdv : 0;
    if (supplyDepthScore >= 0.7) {
      result.breakdown.supplyDepth = 1;
      result.notes.push("Supply to FDV ratio healthy");
    } else {
      result.breakdown.supplyDepth = 0;
      result.flags.push("SUPPLY_OVERHANG");
    }

    const liquidity = Number(dex?.pairs?.[0]?.liquidity?.usd || 0);
    const priceImpact = Number(dex?.pairs?.[0]?.priceImpact || dex?.pairs?.[0]?.priceImpact05m || 100);
    if (liquidity >= 10000 && priceImpact < 2) {
      result.breakdown.liquidity = 1;
      result.notes.push(`Good liquidity depth $${liquidity.toFixed(0)} and price impact ${priceImpact.toFixed(1)}%`);
    } else {
      result.breakdown.liquidity = 0;
      result.flags.push("LOW_LIQUIDITY");
    }

    if (bags?.riskLevel === "high") {
      result.flags.push("BAGS_RISKY_TOKENOMICS");
    }

    result.score = Object.values(result.breakdown).reduce((sum, v) => sum + v, 0);
    result.score = Math.min(result.score, 6);
  } catch (error: any) {
    result.notes.push(`⚠️ Tokenomics analysis failed: ${error?.message || "Unknown"}`);
  }

  return result;
}
