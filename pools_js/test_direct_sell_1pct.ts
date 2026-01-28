import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";
import bs58 from "bs58";
import { Connection, Keypair, PublicKey, clusterApiUrl } from "@solana/web3.js";
import { Telegraf } from "telegraf";
import { tryRaydiumDirectSwapExactIn } from "./raydium_direct_swap.js";
import { Raydium } from "@raydium-io/raydium-sdk-v2";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.join(__dirname, "all-dex.env"),
  override: true,
});

const RPC_CONNECTION = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
const BOT_TOKEN = process.env.BOT_TOKEN || "";
const DASHBOARD_CHANNEL_ID = process.env.DASHBOARD_CHANNEL_ID || process.env.Dashboard_channel_id || "";
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY || "";

const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const WSOL_MINT = "So11111111111111111111111111111111111111112";

function short(x: string) {
  return `${x.slice(0, 4)}…${x.slice(-4)}`;
}

async function findRaydiumPoolIdViaDexScreener(mint: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "application/json" },
    });
    const json: any = await res.json().catch(() => null);
    const pairs: any[] = json?.pairs || [];
    if (!pairs.length) return null;

    // Prefer Raydium-like pairs where quote token is SOL/WSOL and has liquidity.
    const candidates = pairs
      .filter((p) => {
        const dexId = String(p.dexId || "").toLowerCase();
        if (!dexId.includes("raydium")) return false;
        const q = String(p.quoteToken?.address || "");
        const b = String(p.baseToken?.address || "");
        const isThisMint = b === mint || q === mint;
        if (!isThisMint) return false;
        const other = b === mint ? q : b;
        const looksSol = other === WSOL_MINT || String(p.quoteToken?.symbol || "").toUpperCase() === "SOL";
        const liqUsd = Number(p.liquidity?.usd || 0);
        return looksSol && liqUsd > 0;
      })
      .sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0));

    const best = candidates[0];
    if (!best?.pairAddress) return null;
    return String(best.pairAddress);
  } catch {
    return null;
  }
}

async function findRaydiumPoolIdForPairViaDexScreener(mintA: string, mintB: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mintA}`, {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "application/json" },
    });
    const json: any = await res.json().catch(() => null);
    const pairs: any[] = json?.pairs || [];
    if (!pairs.length) return null;

    const candidates = pairs
      .filter((p) => {
        const dexId = String(p.dexId || "").toLowerCase();
        if (!dexId.includes("raydium")) return false;
        const b = String(p.baseToken?.address || "");
        const q = String(p.quoteToken?.address || "");
        const hasBoth = (b === mintA && q === mintB) || (b === mintB && q === mintA);
        if (!hasBoth) return false;
        const liqUsd = Number(p.liquidity?.usd || 0);
        return liqUsd > 0;
      })
      .sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0));

    const best = candidates[0];
    if (!best?.pairAddress) return null;
    return String(best.pairAddress);
  } catch {
    return null;
  }
}

async function findAmmKeyViaJupiterQuote(params: {
  inputMint: string;
  outputMint: string;
  amountRaw: bigint;
}): Promise<{ ammKey: string; label?: string } | null> {
  const { inputMint, outputMint, amountRaw } = params;
  const urls = [
    // Try to prefer Raydium routes when available
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountRaw.toString()}&slippageBps=200&dexes=Raydium`,
    `https://quote-api.jup.ag/v6/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountRaw.toString()}&slippageBps=200&dexes=Raydium`,
    // Fallback without filtering
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountRaw.toString()}&slippageBps=200`,
    `https://quote-api.jup.ag/v6/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountRaw.toString()}&slippageBps=200`,
  ];
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(15000), headers: { Accept: "application/json" } });
      const j: any = await r.json().catch(() => null);
      const data = j?.data ? j.data : j;
      const routePlan = data?.routePlan;
      const steps = Array.isArray(routePlan) ? routePlan : [];
      if (!steps.length) continue;

      // Prefer Raydium steps if present, otherwise take first hop.
      const preferred =
        steps.find((s: any) => String(s?.swapInfo?.label || "").toLowerCase().includes("raydium")) || steps[0];
      const si = preferred?.swapInfo || null;
      const ammKey = si?.ammKey;
      const label = si?.label;
      if (ammKey && typeof ammKey === "string") return { ammKey, label };
    } catch {
      // continue
    }
  }
  return null;
}

async function findRaydiumPoolIdViaSdk(params: {
  connection: Connection;
  owner: Keypair;
  mintA: string;
  mintB: string;
}): Promise<string | null> {
  const raydium = await Raydium.load({
    connection: params.connection,
    owner: params.owner,
    disableLoadToken: true,
    disableFeatureCheck: true,
  });
  const { ammPools, clmmPools, cpmmPools } = await raydium.tradeV2.fetchRoutePoolBasicInfo();
  const all = [...ammPools, ...clmmPools, ...cpmmPools];
  const a = params.mintA;
  const b = params.mintB;
  const match = all.find((p) => {
    const ma = p.mintA.toBase58();
    const mb = p.mintB.toBase58();
    return (ma === a && mb === b) || (ma === b && mb === a);
  });
  return match ? match.id.toBase58() : null;
}

async function main() {
  if (!BOT_TOKEN) throw new Error("Missing BOT_TOKEN in env");
  if (!DASHBOARD_CHANNEL_ID) throw new Error("Missing Dashboard_channel_id (or DASHBOARD_CHANNEL_ID) in env");
  if (!TRADING_PRIVATE_KEY) throw new Error("Missing TRADING_PRIVATE_KEY in env");

  const conn = new Connection(RPC_CONNECTION, { commitment: "confirmed" });
  const wallet = Keypair.fromSecretKey(bs58.decode(TRADING_PRIVATE_KEY));
  const bot = new Telegraf(BOT_TOKEN);

  const tokenAccounts = await conn.getParsedTokenAccountsByOwner(wallet.publicKey, { programId: TOKEN_PROGRAM });
  const tokens = tokenAccounts.value
    .map((ta) => {
      const info: any = ta.account.data.parsed.info;
      const mint = info.mint as string;
      const uiAmount = info.tokenAmount.uiAmount as number;
      const decimals = info.tokenAmount.decimals as number;
      const amountStr = info.tokenAmount.amount as string;
      return { mint, uiAmount, decimals, rawAmount: BigInt(amountStr) };
    })
    .filter((t) => t.uiAmount && t.uiAmount > 0 && t.mint !== WSOL_MINT)
    .sort((a, b) => (b.uiAmount || 0) - (a.uiAmount || 0));

  if (!tokens.length) {
    console.log("No SPL tokens found to test sell.");
    await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, "⚠️ No SPL tokens found to test sell.", { parse_mode: "HTML" });
    return;
  }

  // Pick the first token that has a Raydium pool on DexScreener.
  let chosen: (typeof tokens)[number] | null = null;
  let poolId: string | null = null;
  for (const t of tokens) {
    console.log(`Searching pool via DexScreener for ${short(t.mint)}...`);
    poolId = await findRaydiumPoolIdViaDexScreener(t.mint);
    if (poolId) {
      chosen = t;
      break;
    }
    await new Promise((r) => setTimeout(r, 350));
  }

  if (!chosen || !poolId) {
    console.log("Could not find Raydium pool for any wallet token. Will do a sanity test with SOL->USDC on Raydium.");

    // Sanity test: swap a tiny amount of SOL to USDC via Raydium pool from DexScreener
    const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const amountInLamports = 50_000n; // 0.00005 SOL
    const usdcPool = await findRaydiumPoolIdViaSdk({
      connection: conn,
      owner: wallet,
      mintA: WSOL_MINT,
      mintB: USDC_MINT,
    });
    if (!usdcPool) {
      console.log("Could not find WSOL/USDC pool via Raydium SDK route list.");
      await bot.telegram.sendMessage(
        DASHBOARD_CHANNEL_ID,
        `⚠️ Raydium direct test: wallet tokens have no Raydium pool, and Raydium SDK could not find a WSOL/USDC pool.`,
        { parse_mode: "HTML" }
      );
      return;
    }
    console.log(`Sanity swap via Raydium SDK poolId=${usdcPool} amountInLamports=${amountInLamports.toString()}`);
    const header =
      `🧪 <b>Sanity Test Raydium Direct Swap</b>\n` +
      `Wallet: <code>${wallet.publicKey.toBase58()}</code>\n` +
      `Swap: SOL → USDC\n` +
      `PoolId (Raydium SDK): <code>${usdcPool}</code>\n` +
      `AmountIn: ${(Number(amountInLamports) / 1e9).toFixed(6)} SOL\n\n`;

    await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, header + "⏳ Running swap...", { parse_mode: "HTML" });

    const solBefore = await conn.getBalance(wallet.publicKey);
    console.log(`SOL before: ${(solBefore / 1e9).toFixed(6)}`);
    const res = await tryRaydiumDirectSwapExactIn({
      connection: conn,
      wallet,
      poolId: usdcPool,
      inputMint: WSOL_MINT,
      outputMint: USDC_MINT,
      amountInRaw: amountInLamports,
      slippageBps: 200, // 2%
    });
    await new Promise((r) => setTimeout(r, 1500));
    const solAfter = await conn.getBalance(wallet.publicKey);
    const spentSol = (solBefore - solAfter) / 1e9;
    console.log(`Sanity result poolType=${res.poolType} txIds=${res.txIds.join(",")} spentSol≈${spentSol.toFixed(6)}`);

    const msg =
      header +
      `✅ Result: <b>${res.poolType}</b>\n` +
      `Tx: ${res.txIds.map((t) => `<a href="https://solscan.io/tx/${t}">${short(t)}</a>`).join(" ")}\n` +
      `Spent (est): <b>${spentSol.toFixed(6)} SOL</b>\n` +
      `\nNote: wallet tokens hiện tại không có Raydium pool (đa số là <b>pumpswap</b> và liquidity=0), nên không thể test “sell 1% stuck token” bằng Raydium.\n`;

    await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, msg, { parse_mode: "HTML" });
    return;
  }

  const onePercentRaw = (chosen.rawAmount * 1n) / 100n;
  const amountInRaw = onePercentRaw > 0n ? onePercentRaw : chosen.rawAmount;
  console.log(`Chosen: ${chosen.mint} poolId=${poolId} amountInRaw=${amountInRaw.toString()}`);

  const header =
    `🧪 <b>Test Raydium Direct Sell (1%)</b>\n` +
    `Wallet: <code>${wallet.publicKey.toBase58()}</code>\n` +
    `Token: <code>${chosen.mint}</code> (${short(chosen.mint)})\n` +
    `PoolId (DexScreener): <code>${poolId}</code>\n` +
    `AmountIn: ~${(Number(amountInRaw) / Math.pow(10, chosen.decimals)).toFixed(6)} tokens\n\n`;

  await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, header + "⏳ Running swap...", { parse_mode: "HTML" });

  const solBefore = await conn.getBalance(wallet.publicKey);
  console.log(`SOL before: ${(solBefore / 1e9).toFixed(6)}`);
  const res = await tryRaydiumDirectSwapExactIn({
    connection: conn,
    wallet,
    poolId,
    inputMint: chosen.mint,
    outputMint: WSOL_MINT,
    amountInRaw,
    slippageBps: 1500,
  });
  await new Promise((r) => setTimeout(r, 1500));
  const solAfter = await conn.getBalance(wallet.publicKey);
  const receivedSol = (solAfter - solBefore) / 1e9;
  console.log(`Result poolType=${res.poolType} txIds=${res.txIds.join(",")} receivedSol≈${receivedSol.toFixed(6)}`);

  const msg =
    header +
    `✅ Result: <b>${res.poolType}</b>\n` +
    `Tx: ${res.txIds.map((t) => `<a href="https://solscan.io/tx/${t}">${short(t)}</a>`).join(" ")}\n` +
    `Received (est): <b>${receivedSol.toFixed(6)} SOL</b>\n`;

  await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, msg, { parse_mode: "HTML" });
}

main().catch(async (e) => {
  const msg = `❌ Test direct-sell failed: ${e?.message || String(e)}`;
  console.error(msg);
  try {
    const botToken = process.env.BOT_TOKEN || "";
    const dash = process.env.DASHBOARD_CHANNEL_ID || process.env.Dashboard_channel_id || "";
    if (botToken && dash) {
      const bot = new Telegraf(botToken);
      await bot.telegram.sendMessage(dash, msg, { parse_mode: "HTML" });
    }
  } catch {
    // ignore
  }
  process.exit(1);
});

