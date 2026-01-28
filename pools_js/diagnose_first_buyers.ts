import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { Connection, PublicKey } from "@solana/web3.js";

const __filename = new URL(import.meta.url).pathname;
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.join(__dirname, "all-dex.env"),
  override: true,
});

const RPC_CONNECTION = process.env.RPC_CONNECTION || "https://api.mainnet-beta.solana.com";
const SOLSCAN_BASE_URL = process.env.SOLSCAN_BASE_URL || "https://public-api.solscan.io";
const BIRDEYE_API_KEY = process.env.BIRDEYE_API_KEY || "";
const BIRDEYE_EARLY_LIMIT = parseInt(process.env.BIRDEYE_EARLY_LIMIT || "100", 10);

const POOLS_DATA_FILE = path.join(__dirname, "pools_data.json");

async function main() {
  const poolsData: Record<string, string> = {};
  if (fs.existsSync(POOLS_DATA_FILE)) {
    Object.assign(poolsData, JSON.parse(fs.readFileSync(POOLS_DATA_FILE, "utf-8")));
  }

  const targetMintArg = process.argv[2];
  const targetMint =
    targetMintArg || Object.keys(poolsData)[0] || "So11111111111111111111111111111111111111112";
    const poolAddress = poolsData[targetMint];

  console.log("\n🔍 First Buyers Diagnostic\n");
  console.log(`Mint: ${targetMint}`);
  if (poolAddress) {
    console.log(`  Pool address: ${poolAddress}`);
  } else {
    console.log("  Pool address not available in pools_data.json");
  }

  const connection = new Connection(RPC_CONNECTION, { commitment: "confirmed" });

  const birdeyeResult = await fetchBirdeyeTrades(targetMint);
  console.log(`\n🐦 Birdeye early trades: ${birdeyeResult.success ? "OK" : "FAIL"}`);
  console.log(`  Trades returned: ${birdeyeResult.count}`);
  if (!birdeyeResult.success && birdeyeResult.error) {
    console.log(`  Error: ${birdeyeResult.error}`);
  }

  const dexscreenerResult = await fetchDexscreenerToken(targetMint);
  console.log(`\n📊 DexScreener token lookup: ${dexscreenerResult.success ? "OK" : "FAIL"}`);
  if (dexscreenerResult.success) {
    console.log(`  Pairs reported: ${dexscreenerResult.pairs}`);
    console.log(
      `  Highest liquidity pair: ${dexscreenerResult.bestLiquidity.toLocaleString(undefined, {
        maximumFractionDigits: 2,
      })} USD`
    );
  } else {
    console.log(`  Error: ${dexscreenerResult.error}`);
  }

  const solscanMeta = await fetchSolscanMeta(targetMint);
  console.log(`\n🧾 Solscan token metadata: ${solscanMeta.success ? "OK" : "FAIL"}`);
  if (solscanMeta.success) {
    console.log(`  Name: ${solscanMeta.name}`);
    console.log(`  Symbol: ${solscanMeta.symbol}`);
    console.log(`  Supply: ${solscanMeta.supply.toLocaleString()} (decimals ${solscanMeta.decimals})`);
  } else {
    console.log(`  Error: ${solscanMeta.error}`);
  }

  if (poolAddress) {
    const rpcResult = await fetchRpcBuyers(connection, poolAddress, targetMint);
    console.log(`\n🔁 RPC fallback buyers: ${rpcResult.success ? "OK" : "FAIL"}`);
    console.log(`  Signatures checked: ${rpcResult.signatures}`);
    console.log(`  Buyers detected: ${rpcResult.uniqueBuyers}`);
      if (rpcResult.firstBuyer) {
      console.log(`  First buyer: ${rpcResult.firstBuyer.wallet} amount=${rpcResult.firstBuyer.amount}`);
      const solscanAccount = await fetchSolscanAccount(rpcResult.firstBuyer.wallet, mint);
      if (solscanAccount.success) {
        console.log(
          `  🔄 Solscan account ${solscanAccount.wallet} holds ${solscanAccount.balance.toFixed(4)} ${solscanAccount.symbol}`
        );
      }
    }
  }

  console.log("\n✅ Diagnostic finished\n");
}

async function fetchBirdeyeTrades(mint: string) {
  if (!BIRDEYE_API_KEY) {
    return { success: false, count: 0, error: "Missing BIRDEYE_API_KEY" };
  }

  try {
    const url = `https://public-api.birdeye.so/defi/token_trades?address=${mint}&limit=${BIRDEYE_EARLY_LIMIT}&side=buy`;
    const res = await fetch(url, {
      headers: {
        accept: "application/json",
        "x-chain": "solana",
        "X-API-KEY": BIRDEYE_API_KEY,
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return { success: false, count: 0, error: `HTTP ${res.status}` };
    }
    const body = await res.json();
    const trades = (body?.data?.trades || body?.trades || []).filter((t: any) => !!(t.wallet || t.buyer));
    return { success: true, count: trades.length };
  } catch (err: any) {
    return { success: false, count: 0, error: err.message };
  }
}

async function fetchDexscreenerToken(mint: string) {
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return { success: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    const pairs = data.pairs || [];
    let bestLiquidity = 0;
    pairs.forEach((pair: any) => {
      const liquidity = parseFloat(String(pair.liquidity?.usd || "0"));
      if (liquidity > bestLiquidity) bestLiquidity = liquidity;
    });
    return { success: true, pairs: pairs.length, bestLiquidity };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function fetchSolscanMeta(mint: string) {
  try {
    const res = await fetch(`${SOLSCAN_BASE_URL}/token/meta?tokenAddress=${mint}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return { success: false, error: `HTTP ${res.status}` };
    }
    const body = await res.json();
    return {
      success: true,
      name: body?.name || "Unknown",
      symbol: body?.symbol || "N/A",
      supply: Number(body?.supply || body?.totalSupply || 0),
      decimals: Number(body?.decimals || body?.tokenDecimal || 0),
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function fetchRpcBuyers(connection: Connection, poolAddress: string, mint: string) {
  try {
    const signatures = await connection.getSignaturesForAddress(new PublicKey(poolAddress), { limit: 6 });
    const buyers: Record<string, number> = {};
    for (const sigInfo of signatures) {
      const tx = await connection.getParsedTransaction(sigInfo.signature, "confirmed");
      if (!tx?.meta) continue;
      const mintAddress = mint;
      const postBalances = (tx.meta.postTokenBalances || []).filter(
        (entry) => entry.mint === mintAddress
      );
      for (const entry of postBalances) {
        const pre = tx.meta.preTokenBalances?.find((p) => p?.accountIndex === entry.accountIndex);
        const before = getAmount(pre?.uiTokenAmount);
        const after = getAmount(entry.uiTokenAmount);
        const diff = after - before;
        if (diff <= 0) continue;
        const wallet = entry.owner || tx.transaction.message.accountKeys[entry.accountIndex]?.pubkey;
        if (!wallet) continue;
        buyers[wallet] = (buyers[wallet] || 0) + diff;
      }
      if (Object.keys(buyers).length >= 5) break;
    }
    const uniqueWallets = Object.entries(buyers).map(([wallet, amount]) => ({ wallet, amount }));
    uniqueWallets.sort((a, b) => b.amount - a.amount);
    return {
      success: true,
      signatures: signatures.length,
      uniqueBuyers: uniqueWallets.length,
      firstBuyer: uniqueWallets[0] || null,
    };
  } catch (err: any) {
    return { success: false, signatures: 0, uniqueBuyers: 0, error: err.message };
  }
}

async function fetchSolscanAccount(wallet: string, mint: string) {
  try {
    const res = await fetch(`${SOLSCAN_BASE_URL}/account/tokens?account=${wallet}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return { success: false, wallet, balance: 0, error: `HTTP ${res.status}` };
    }
    const body = await res.json();
    const tokenEntry = (body || []).find((entry: any) => entry.tokenAddress === mint);
    if (!tokenEntry) {
      return { success: false, wallet, balance: 0, error: "token not found" };
    }
    const rawAmount = Number(tokenEntry?.amount || tokenEntry?.tokenAmount?.amount || 0);
    const decimals = tokenEntry?.tokenAmount?.decimals ?? tokenEntry?.decimals ?? 0;
    const balance = decimals ? rawAmount / Math.pow(10, decimals) : rawAmount;
    return { success: true, wallet, balance, symbol: tokenEntry?.symbol || "TOKEN" };
  } catch (err: any) {
    return { success: false, wallet, balance: 0, error: err.message };
  }
}

function getAmount(tokenAmount?: { uiAmount?: number; amount?: string }) {
  if (!tokenAmount) return 0;
  if (typeof tokenAmount.uiAmount === "number") {
    return tokenAmount.uiAmount;
  }
  if (typeof tokenAmount.amount === "string") {
    return Number(tokenAmount.amount);
  }
  return 0;
}

main().catch((err) => {
  console.error("Diagnostic failed:", err);
  process.exit(1);
});
