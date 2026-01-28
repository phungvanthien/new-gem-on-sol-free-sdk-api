import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";
import { Connection, PublicKey, Keypair, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.join(__dirname, "all-dex.env"),
  override: true,
});

const RPC_CONNECTION = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY || "";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

async function checkTokenTradability(mint: string, amountRaw: string) {
  const results: any = {
    mint,
    jupiterV6: null,
    jupiterLite: null,
    dexscreener: null,
    birdeye: null,
    poolAddress: null,
  };

  // Check Jupiter V6
  try {
    const res = await fetch(
      `https://quote-api.jup.ag/v6/quote?inputMint=${mint}&outputMint=${SOL_MINT}&amount=${amountRaw}&slippageBps=500`,
      { signal: AbortSignal.timeout(10000), headers: { Accept: "application/json" } }
    );
    const data = await res.json();
    if (res.ok && data.outAmount) {
      results.jupiterV6 = { success: true, outAmount: data.outAmount };
    } else {
      results.jupiterV6 = { success: false, error: data.error || res.statusText };
    }
  } catch (e: any) {
    results.jupiterV6 = { success: false, error: e.message };
  }

  // Check Jupiter Lite
  try {
    const res = await fetch(
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${mint}&outputMint=${SOL_MINT}&amount=${amountRaw}&slippageBps=500`,
      { signal: AbortSignal.timeout(10000), headers: { Accept: "application/json" } }
    );
    const data = await res.json();
    if (res.ok && data.outAmount) {
      results.jupiterLite = { success: true, outAmount: data.outAmount };
    } else {
      results.jupiterLite = { success: false, error: data.error || res.statusText };
    }
  } catch (e: any) {
    results.jupiterLite = { success: false, error: e.message };
  }

  // Check DexScreener
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, {
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json();
    if (data.pairs && data.pairs.length > 0) {
      const hasLiquidity = data.pairs.some((p: any) => parseFloat(p.liquidity?.usd || "0") > 0);
      results.dexscreener = { success: true, hasLiquidity, pairs: data.pairs.length };
    } else {
      results.dexscreener = { success: false, error: "No pairs found" };
    }
  } catch (e: any) {
    results.dexscreener = { success: false, error: e.message };
  }

  // Check Birdeye (if API key available)
  if (process.env.BIRDEYE_API_KEY) {
    try {
      const res = await fetch(
        `https://public-api.birdeye.so/v1/token/overview?address=${mint}`,
        {
          headers: { "X-API-KEY": process.env.BIRDEYE_API_KEY },
          signal: AbortSignal.timeout(10000),
        }
      );
      const data = await res.json();
      if (res.ok && data.data) {
        results.birdeye = { success: true, price: data.data.price };
      } else {
        results.birdeye = { success: false, error: data.message || "No data" };
      }
    } catch (e: any) {
      results.birdeye = { success: false, error: e.message };
    }
  }

  // Check if we have pool address in pools_data.json
  try {
    const poolsData = JSON.parse(fs.readFileSync(path.join(__dirname, "pools_data.json"), "utf-8"));
    if (poolsData[mint]) {
      results.poolAddress = poolsData[mint];
    }
  } catch (e) {
    // Ignore
  }

  return results;
}

async function main() {
  if (!TRADING_PRIVATE_KEY) {
    console.error("❌ Missing TRADING_PRIVATE_KEY");
    process.exit(1);
  }

  const wallet = Keypair.fromSecretKey(bs58.decode(TRADING_PRIVATE_KEY));
  const conn = new Connection(RPC_CONNECTION, { commitment: "confirmed" });

  console.log(`\n🔍 Diagnosing sell issues for wallet: ${wallet.publicKey.toBase58()}\n`);

  const tokenAccounts = await conn.getParsedTokenAccountsByOwner(wallet.publicKey, {
    programId: TOKEN_PROGRAM,
  });

  const tokens: Array<{ mint: string; uiAmount: number; decimals: number; rawAmount: string }> = [];

  for (const ta of tokenAccounts.value) {
    const info: any = ta.account.data.parsed.info;
    const mint = info.mint as string;
    const uiAmount = info.tokenAmount.uiAmount as number;
    const decimals = info.tokenAmount.decimals as number;
    const amountStr = info.tokenAmount.amount as string;
    if (!uiAmount || uiAmount <= 0) continue;
    if (mint === SOL_MINT) continue;
    tokens.push({ mint, uiAmount, decimals, rawAmount: amountStr });
  }

  console.log(`📊 Found ${tokens.length} tokens to check\n`);

  const diagnostics: any[] = [];

  for (const token of tokens) {
    const shortMint = `${token.mint.slice(0, 4)}…${token.mint.slice(-4)}`;
    console.log(`🔍 Checking ${shortMint} (${token.uiAmount.toFixed(4)} tokens)...`);

    const result = await checkTokenTradability(token.mint, token.rawAmount);
    diagnostics.push({ ...token, ...result });

    const tradable = result.jupiterV6?.success || result.jupiterLite?.success;
    console.log(
      `   ${tradable ? "✅" : "❌"} Jupiter: V6=${result.jupiterV6?.success ? "✅" : "❌"}, Lite=${result.jupiterLite?.success ? "✅" : "❌"}`
    );
    if (result.dexscreener?.success) {
      console.log(`   📊 DexScreener: ${result.dexscreener.hasLiquidity ? "Has liquidity" : "No liquidity"} (${result.dexscreener.pairs} pairs)`);
    }
    if (result.poolAddress) {
      console.log(`   🏊 Pool address: ${result.poolAddress}`);
    }

    await new Promise((r) => setTimeout(r, 500)); // Rate limit
  }

  // Summary
  console.log(`\n📊 ===== DIAGNOSIS SUMMARY =====\n`);

  const tradableOnJupiter = diagnostics.filter((d) => d.jupiterV6?.success || d.jupiterLite?.success);
  const notTradableOnJupiter = diagnostics.filter((d) => !d.jupiterV6?.success && !d.jupiterLite?.success);
  const hasDexScreenerLiquidity = diagnostics.filter((d) => d.dexscreener?.hasLiquidity);

  console.log(`✅ Tradable on Jupiter: ${tradableOnJupiter.length}/${diagnostics.length}`);
  console.log(`❌ Not tradable on Jupiter: ${notTradableOnJupiter.length}/${diagnostics.length}`);
  console.log(`📊 Has liquidity on DexScreener: ${hasDexScreenerLiquidity.length}/${diagnostics.length}`);

  if (notTradableOnJupiter.length > 0) {
    console.log(`\n❌ Tokens NOT tradable on Jupiter:\n`);
    for (const token of notTradableOnJupiter) {
      const shortMint = `${token.mint.slice(0, 8)}…${token.mint.slice(-8)}`;
      console.log(`   ${shortMint}`);
      console.log(`      Balance: ${token.uiAmount.toFixed(4)}`);
      console.log(`      Jupiter V6 error: ${token.jupiterV6?.error || "N/A"}`);
      console.log(`      Jupiter Lite error: ${token.jupiterLite?.error || "N/A"}`);
      if (token.dexscreener?.success) {
        console.log(`      DexScreener: ${token.dexscreener.hasLiquidity ? "Has liquidity" : "No liquidity"}`);
      }
      if (token.poolAddress) {
        console.log(`      Pool: ${token.poolAddress}`);
      }
      console.log();
    }
  }

  // Save detailed report
  const reportPath = path.join(__dirname, "sell_diagnosis_report.json");
  fs.writeFileSync(reportPath, JSON.stringify(diagnostics, null, 2));
  console.log(`\n💾 Detailed report saved to: ${reportPath}\n`);
}

main().catch((e) => {
  console.error("❌ Fatal error:", e);
  process.exit(1);
});
