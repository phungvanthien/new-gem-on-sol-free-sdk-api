import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";
import { Connection, PublicKey, Keypair, VersionedTransaction, Transaction, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";
import { Telegraf } from "telegraf";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.join(__dirname, "all-dex.env"),
  override: true,
});

const RPC_CONNECTION = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
const DASHBOARD_CHANNEL_ID = process.env.DASHBOARD_CHANNEL_ID || process.env.Dashboard_channel_id || "";
const BOT_TOKEN = process.env.BOT_TOKEN || "";
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY || "";

const CONFIRM_SELL_ALL = (process.env.CONFIRM_SELL_ALL || "0") === "1";
const SLIPPAGE_BPS = parseInt(process.env.SELL_ALL_SLIPPAGE_BPS || "500", 10); // 5% default
const MIN_TOKEN_SOL_VALUE = parseFloat(process.env.SELL_ALL_MIN_TOKEN_SOL || "0"); // sell everything by default

const SOL_MINT = "So11111111111111111111111111111111111111112";
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

function short(m: string) {
  return `${m.slice(0, 4)}…${m.slice(-4)}`;
}

async function fetchJsonWithRetry(url: string, init: RequestInit = {}, tries = 3): Promise<any> {
  let lastErr: any = null;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, { ...init, headers: { Accept: "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(20000) });
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      if (!res.ok) {
        const msg = json?.error || `${res.status} ${res.statusText}`;
        throw new Error(msg);
      }
      return json;
    } catch (e: any) {
      lastErr = e;
      const wait = Math.min(2000 * i, 5000);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastErr;
}

async function main() {
  console.log("🚀 Starting sell-all script...");
  console.log(`Mode: ${CONFIRM_SELL_ALL ? "EXECUTE (will sell)" : "DRY-RUN (quotes only)"}`);
  
  if (!BOT_TOKEN) throw new Error("Missing BOT_TOKEN in env");
  if (!DASHBOARD_CHANNEL_ID) throw new Error("Missing Dashboard_channel_id (or DASHBOARD_CHANNEL_ID) in env");
  if (!TRADING_PRIVATE_KEY) throw new Error("Missing TRADING_PRIVATE_KEY in env");

  const wallet = Keypair.fromSecretKey(bs58.decode(TRADING_PRIVATE_KEY));
  console.log(`💰 Wallet: ${wallet.publicKey.toBase58()}`);
  
  const conn = new Connection(RPC_CONNECTION, { commitment: "confirmed" });
  const bot = new Telegraf(BOT_TOKEN);

  console.log("📊 Fetching token accounts...");
  const tokenAccounts = await conn.getParsedTokenAccountsByOwner(wallet.publicKey, { programId: TOKEN_PROGRAM });
  console.log(`   Found ${tokenAccounts.value.length} token accounts`);

  const tokens: Array<{
    mint: string;
    uiAmount: number;
    decimals: number;
    rawAmount: bigint;
  }> = [];

  for (const ta of tokenAccounts.value) {
    const info: any = ta.account.data.parsed.info;
    const mint = info.mint as string;
    const uiAmount = info.tokenAmount.uiAmount as number;
    const decimals = info.tokenAmount.decimals as number;
    const amountStr = info.tokenAmount.amount as string;
    if (!uiAmount || uiAmount <= 0) continue;
    if (mint === SOL_MINT) continue;
    tokens.push({ mint, uiAmount, decimals, rawAmount: BigInt(amountStr) });
  }

  const header =
    `🧾 <b>Sell-all to SOL</b>\n` +
    `Wallet: <code>${wallet.publicKey.toBase58()}</code>\n` +
    `Mode: <b>${CONFIRM_SELL_ALL ? "EXECUTE" : "DRY-RUN (quotes only)"}</b>\n` +
    `Slippage: <b>${(SLIPPAGE_BPS / 100).toFixed(2)}%</b>\n` +
    `Min token value filter: <b>${MIN_TOKEN_SOL_VALUE} SOL</b>\n` +
    `Time: ${new Date().toLocaleString("en-US", { timeZone: "UTC" })} UTC\n\n`;

  if (tokens.length === 0) {
    console.log("⚠️  No SPL tokens found");
    await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, header + "No SPL tokens to sell (excluding SOL).", { parse_mode: "HTML" });
    return;
  }

  console.log(`\n📋 Processing ${tokens.length} tokens...\n`);

  // Quote each token -> SOL (best route)
  const rows: Array<{
    mint: string;
    uiAmount: number;
    decimals: number;
    outLamports?: number;
    err?: string;
    willSell: boolean;
    sold?: boolean;
    sig?: string;
  }> = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const amountRaw = t.rawAmount.toString();
    const shortMint = short(t.mint);
    
    console.log(`[${i + 1}/${tokens.length}] ${shortMint} (${t.uiAmount.toFixed(4)} tokens)...`);
    
    // Try Jupiter Lite API first (more reliable), then V6 as fallback
    let quote: any = null;
    let quoteError: string | null = null;
    let usedLiteApi = false;
    
    // Try Lite API first
    try {
      const liteQuote = await fetchJsonWithRetry(
        `https://lite-api.jup.ag/swap/v1/quote?inputMint=${t.mint}&outputMint=${SOL_MINT}&amount=${amountRaw}&slippageBps=${SLIPPAGE_BPS}`,
        {},
        2
      );
      if (liteQuote?.data?.outAmount) {
        quote = liteQuote.data;
        usedLiteApi = true;
      } else if (liteQuote?.outAmount) {
        quote = liteQuote;
        usedLiteApi = true;
      } else {
        quoteError = liteQuote?.error || "No outAmount from Lite API";
      }
    } catch (e: any) {
      quoteError = `Lite API: ${e.message}`;
    }
    
    // Fallback to V6 if Lite failed
    if (!quote?.outAmount) {
      try {
        const v6Quote = await fetchJsonWithRetry(
          `https://quote-api.jup.ag/v6/quote?inputMint=${t.mint}&outputMint=${SOL_MINT}&amount=${amountRaw}&slippageBps=${SLIPPAGE_BPS}`,
          {},
          2
        );
        if (v6Quote?.error) throw new Error(String(v6Quote.error));
        if (!v6Quote?.outAmount) throw new Error("No outAmount from V6 API");
        quote = v6Quote;
        usedLiteApi = false;
      } catch (e: any) {
        // Both APIs failed - add to not tradable list and continue
        const finalError = quoteError ? `${quoteError}; V6: ${e.message}` : e.message;
        console.log(`   ❌ Failed: ${finalError.slice(0, 80)}`);
        rows.push({ mint: t.mint, uiAmount: t.uiAmount, decimals: t.decimals, err: finalError, willSell: false });
        continue; // Skip to next token
      }
    }
    
    try {
      const outLamports = BigInt(quote.outAmount);
      const outSol = Number(outLamports) / 1e9;
      const willSell = outSol >= MIN_TOKEN_SOL_VALUE;
      console.log(`   ✅ Quote: ${outSol.toFixed(6)} SOL (${usedLiteApi ? "Lite API" : "V6 API"})${willSell ? " - WILL SELL" : " - below min filter"}`);
      rows.push({ mint: t.mint, uiAmount: t.uiAmount, decimals: t.decimals, outLamports: Number(outLamports), willSell, usedLiteApi });

      // Execute swap if confirmed and passes filter
      if (CONFIRM_SELL_ALL && willSell) {
        console.log(`   💰 Executing sell...`);
        // Use the same API that provided the quote
        const swapApiUrl = usedLiteApi 
          ? "https://lite-api.jup.ag/swap/v1/swap"
          : "https://quote-api.jup.ag/v6/swap";
        
        try {
          const swap = await fetchJsonWithRetry(
            swapApiUrl,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                quoteResponse: quote,
                userPublicKey: wallet.publicKey.toBase58(),
                wrapAndUnwrapSol: true,
                dynamicComputeUnitLimit: true,
                prioritizationFeeLamports: "auto",
              }),
            },
            3
          );
          if (!swap?.swapTransaction) throw new Error("No swapTransaction");
          const buf = Buffer.from(swap.swapTransaction, "base64");
          let tx: Transaction | VersionedTransaction;
          try {
            tx = VersionedTransaction.deserialize(buf);
            tx.sign([wallet]);
          } catch {
            tx = Transaction.from(buf);
            (tx as Transaction).sign(wallet);
          }
          const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5, preflightCommitment: "confirmed" });
          // Best-effort confirm
          for (let i = 0; i < 10; i++) {
            await new Promise((r) => setTimeout(r, 2000));
            const st = await conn.getSignatureStatus(sig);
            if (st?.value?.err) throw new Error(`Tx failed: ${JSON.stringify(st.value.err)}`);
            if (st?.value?.confirmationStatus === "confirmed" || st?.value?.confirmationStatus === "finalized") break;
          }
          rows[rows.length - 1].sold = true;
          rows[rows.length - 1].sig = sig;
          console.log(`   ✅ Sold! Tx: ${sig}`);
        } catch (e: any) {
          rows[rows.length - 1].sold = false;
          rows[rows.length - 1].err = `Sell failed: ${e.message || String(e)}`;
          console.log(`   ❌ Sell failed: ${e.message || String(e)}`);
        }
      }
    } catch (e: any) {
      const err = e?.message || String(e);
      rows.push({ mint: t.mint, uiAmount: t.uiAmount, decimals: t.decimals, err, willSell: false });
    }

    // gentle pacing to reduce 429
    await new Promise((r) => setTimeout(r, 250));
  }

  const tradable = rows.filter((r) => r.outLamports != null);
  const notTradable = rows.filter((r) => r.outLamports == null);
  const estSol = tradable.reduce((acc, r) => acc + (r.outLamports! / 1e9), 0);
  const willSellCount = tradable.filter((r) => r.willSell).length;
  const soldCount = rows.filter((r) => r.sold).length;
  
  console.log(`\n📊 Summary:`);
  console.log(`   Tradable: ${tradable.length}/${rows.length}`);
  console.log(`   Not tradable: ${notTradable.length}/${rows.length}`);
  console.log(`   Estimated SOL: ${estSol.toFixed(6)} SOL`);
  if (CONFIRM_SELL_ALL) {
    console.log(`   Sold: ${soldCount}/${willSellCount}`);
  }

  let msg = header;
  msg += `Tokens found: <b>${rows.length}</b>\n`;
  msg += `Tradable (quote ok): <b>${tradable.length}</b>\n`;
  msg += `Not tradable / quote failed: <b>${notTradable.length}</b>\n`;
  msg += `Estimated SOL (sum quotes): <b>${estSol.toFixed(6)} SOL</b>\n`;
  if (MIN_TOKEN_SOL_VALUE > 0) msg += `Will sell (passes min filter): <b>${willSellCount}</b>\n`;
  msg += `\n`;

  // Show top 25 by estimated SOL
  const top = [...tradable].sort((a, b) => (b.outLamports! - a.outLamports!)).slice(0, 25);
  if (top.length) {
    msg += `📌 <b>Top estimated SOL (up to 25)</b>\n`;
    for (const r of top) {
      const outSol = (r.outLamports! / 1e9).toFixed(6);
      msg += `- <code>${short(r.mint)}</code> | ${r.uiAmount.toLocaleString(undefined, { maximumFractionDigits: 6 })} → <b>${outSol} SOL</b>`;
      if (CONFIRM_SELL_ALL) {
        msg += r.sold ? ` ✅` : ` ❌`;
      } else {
        msg += r.willSell ? ` ✅(would sell)` : ` ⏭️(skip)`; 
      }
      if (r.sig) msg += ` | <code>${r.sig}</code>`;
      msg += `\n`;
    }
    msg += `\n`;
  }

  if (notTradable.length) {
    msg += `⚠️ <b>Quote failed / not tradable (up to 20)</b>\n`;
    for (const r of notTradable.slice(0, 20)) {
      msg += `- <code>${short(r.mint)}</code> | ${r.uiAmount.toLocaleString(undefined, { maximumFractionDigits: 6 })} | ${r.err ? r.err.slice(0, 120) : "quote failed"}\n`;
    }
    if (notTradable.length > 20) msg += `... +${notTradable.length - 20} more\n`;
  }

  msg += `\n`;
  msg += CONFIRM_SELL_ALL
    ? `✅ <b>Execute mode</b>: completed.`
    : `To execute selling all, re-run with <code>CONFIRM_SELL_ALL=1</code> (optionally set <code>SELL_ALL_MIN_TOKEN_SOL</code>).`;

  console.log(`\n📤 Sending report to Dashboard channel...`);
  await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, msg, { parse_mode: "HTML", disable_web_page_preview: true });
  console.log(`✅ Report sent to Dashboard channel: ${DASHBOARD_CHANNEL_ID}\n`);
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});

