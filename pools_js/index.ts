import { Connection, PublicKey, Keypair, Transaction, VersionedTransaction, clusterApiUrl } from "@solana/web3.js";
import { Telegraf, Markup } from "telegraf";
import bs58 from "bs58";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import {
  RAYDIUM_AUTHORITY,
  RAYDIUM_POOL,
  RAYDIUM_CLMM_PROGRAM,
  RAYDIUM_CPMM_PROGRAM,
  RAYDIUM_LAUNCHPAD_PROGRAM,
  METEORA_AMM_PROGRAM,
  METEORA_DLMM_PROGRAM,
  METEORA_DAMM_V2_PROGRAM,
  METEORA_DBC_PROGRAM,
  ORCA_WHIRLPOOL_PROGRAM,
  PUMPFUN_PROGRAM,
  PUMPSWAP_PROGRAM,
  MOONSHOT_PROGRAM,
  HEAVEN_PROGRAM,
  SUGAR_PROGRAM,
  BOOP_FUN_PROGRAM,
  WRAPPED_SOL,
  TokenInfo,
  Config,
  truncateAddress,
  calculatePercentage,
  formatTokenSupply,
  checkValues,
  checkTokenPrice,
} from "./utils.js";
import { tryRaydiumDirectSwapExactIn } from "./raydium_direct_swap.js";
import { tryDirectSwapExactIn } from "./dex_swap/dispatcher.js";
import { evaluateTokenV2 } from "./gemScoreEngineV2.js";
import {
  convertToExtended,
  formatTelegramAlertV2,
  getExpectedOutcome,
  getSniperWindow,
  MarketData,
} from "./telegramAlertFormatterV2.js";
import { visualizeScoreBreakdown } from "./scoreVisualizer.js";
import { appendGemStat } from "./gemStatsRecorder.js";
import {
  recordInitialGemState,
  getGemsForConfirmationCheck,
  removeFromTracker,
  checkConfirmationConditions,
} from "./gemConfirmationTracker.js";

// Import readEntries for debugging
import { readEntries } from "./gemConfirmationTracker.js";
import { formatGemConfirmationAlert } from "./gemConfirmationFormatter.js";
import { fetchTokenPriceData, getSolUsdPrice } from "./priceService.js";

class RpcLimiter {
  private queue: Array<() => void> = [];
  private interval: NodeJS.Timeout;
  constructor(private rps: number) {
    const tickMs = Math.max(1000 / Math.max(1, rps), 1);
    this.interval = setInterval(() => this.drainOne(), tickMs);
    this.interval.unref?.();
  }
  private drainOne() {
    const job = this.queue.shift();
    if (job) job();
  }
  run<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push(() => {
        fn().then(resolve).catch(reject);
      });
    });
  }
}

const rpcLimiter = new RpcLimiter(parseInt(Config.RPC_RPS || "10", 10) || 10);

// Use configured RPC for both websocket + http calls (falls back to public mainnet-beta).
const solanaConnection = new Connection(Config.RPC_CONNECTION || clusterApiUrl("mainnet-beta"), {
  wsEndpoint: Config.WSS_CONNECTION,
});
console.log("RPC_CONNECTION:", Config.RPC_CONNECTION || clusterApiUrl("mainnet-beta"));
console.log("WSS_CONNECTION:", Config.WSS_CONNECTION);
if (!Config.BOT_TOKEN || !Config.CHANNEL_ID) {
  throw new Error(
    "Missing required env. Create a .env file (see pools_js/env.example) and set BOT_TOKEN and CHANNEL_ID."
  );
}
const bot = new Telegraf(Config.BOT_TOKEN);

const METADATA_PROGRAM_ID = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";
// Heartbeat messages are disabled permanently (they were noisy in channels).
// If you want a health signal, prefer logging to console or sending to a private admin chat.

function readU32LE(buf: Buffer, offset: number) {
  return buf.readUInt32LE(offset);
}

function readRustString(buf: Buffer, offset: number) {
  const len = readU32LE(buf, offset);
  const start = offset + 4;
  const end = start + len;
  const value = buf.slice(start, end).toString("utf8").replace(/\0/g, "").trim();
  return { value, next: end };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<any | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchTokenMetadata(mint: string) {
  const mintPk = new PublicKey(mint);
  const programPk = new PublicKey(METADATA_PROGRAM_ID);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), programPk.toBuffer(), mintPk.toBuffer()],
    programPk
  );
  const acct = await rpcLimiter.run(() => solanaConnection.getAccountInfo(pda, "confirmed"));
  if (!acct?.data) return null;

  // Metaplex Metadata layout (enough for name/symbol/uri + isMutable):
  // key:u8 | updateAuth:32 | mint:32 | data{name,symbol,uri,...} | primarySaleHappened:bool | isMutable:bool | ...
  const buf = Buffer.from(acct.data);
  let i = 0;
  i += 1; // key
  i += 32; // update authority
  i += 32; // mint

  const name = readRustString(buf, i); i = name.next;
  const symbol = readRustString(buf, i); i = symbol.next;
  const uri = readRustString(buf, i); i = uri.next;
  i += 2; // sellerFeeBasisPoints (u16)
  const hasCreators = buf.readUInt8(i); i += 1;
  if (hasCreators) {
    const creatorLen = readU32LE(buf, i); i += 4;
    // each creator: pubkey(32) + verified(u8) + share(u8)
    i += creatorLen * (32 + 1 + 1);
  }
  i += 1; // primarySaleHappened
  const isMutable = buf.readUInt8(i) === 1;

  return { name: name.value, symbol: symbol.value, uri: uri.value, isMutable };
}

async function setupBotInteractions() {
  // Telegram "menu commands"
  await bot.telegram.setMyCommands([
    { command: "start", description: "Bắt đầu" },
    { command: "help", description: "Hướng dẫn" },
    { command: "status", description: "Trạng thái bot" },
    { command: "portfolio", description: "Xem portfolio report" },
  ]);

  bot.start(async (ctx) => {
    await ctx.reply(
      "Bot đang chạy và sẽ tự động gửi alert pool mới lên channel.\n\nBạn có thể dùng:\n- /status\n- /help",
      Markup.keyboard([["/status", "/help"]]).resize()
    );
  });

  bot.command("help", async (ctx) => {
    await ctx.reply(
      "Cách dùng:\n- /status: xem cấu hình/rpc đang dùng\n\nLưu ý: bot chỉ post alert vào channel đã cấu hình (CHANNEL_ID).",
      Markup.keyboard([["/status"]]).resize()
    );
  });

  bot.command("status", async (ctx) => {
    const rpc = Config.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
    await ctx.reply(
      `Status: OK\nRPC: ${rpc}\nChannel: ${Config.CHANNEL_ID}`,
      Markup.keyboard([["/help"]]).resize()
    );
  });

  bot.command("portfolio", async (ctx) => {
    if (!Config.TRADING_ENABLED || !tradingWallet) {
      await ctx.reply("❌ Trading chưa được bật hoặc trading wallet chưa được khởi tạo.");
      return;
    }
    
    const dashboardChannelId = Config.DASHBOARD_CHANNEL_ID || '-1003502670290';
    const chatId = String(ctx.chat.id);
    const isFromDashboardChannel = chatId === dashboardChannelId;
    
    console.log(`📊 [Command] User requested portfolio report via /portfolio command`);
    console.log(`📤 Chat ID: ${chatId}, Dashboard Channel: ${dashboardChannelId}, Is from Dashboard: ${isFromDashboardChannel}`);
    
    // If command is from Dashboard channel, reply directly in channel
    if (isFromDashboardChannel) {
      try {
        await ctx.reply("📊 Đang tạo portfolio report... Vui lòng đợi (có thể mất 30-60 giây)...");
        // Generate and send portfolio report directly to this channel
        await sendPortfolioReportToChannel(dashboardChannelId);
        console.log(`✅ [Command] Portfolio report sent directly to Dashboard channel via /portfolio command`);
      } catch (error: any) {
        const errorMsg = error.message || String(error);
        console.error(`❌ [Command] Failed to send portfolio report:`, errorMsg);
        await ctx.reply(`❌ Lỗi khi tạo portfolio report:\n${errorMsg}`);
      }
    } else {
      // If command is from private chat, send to Dashboard channel
      await ctx.reply("📊 Đang tạo portfolio report... Vui lòng đợi (có thể mất 30-60 giây)...");
      
      try {
        await sendPortfolioReport();
        await ctx.reply(`✅ Portfolio report đã được gửi đến Dashboard channel (${dashboardChannelId})!`);
        console.log(`✅ [Command] Portfolio report sent to Dashboard channel via /portfolio command from private chat`);
      } catch (error: any) {
        const errorMsg = error.message || String(error);
        console.error(`❌ [Command] Failed to send portfolio report:`, errorMsg);
        await ctx.reply(`❌ Lỗi khi tạo portfolio report:\n${errorMsg}\n\n` +
          `⚠️ Lưu ý: Bot cần được thêm vào channel Dashboard với quyền gửi message.`);
      }
    }
  });

  // Optional: reply to any unknown message to guide the user.
  bot.on("message", async (ctx) => {
    await ctx.reply("Gõ /help để xem các lệnh có sẵn.");
  });

  // IMPORTANT: bot.launch() never resolves until stop; don't await it or it will block the watcher.
  bot.launch()
    .then(() => console.log("Telegram bot polling enabled"))
    .catch((e) => console.warn("bot.launch error:", e));

  process.once("SIGINT", () => bot.stop("SIGINT"));
  process.once("SIGTERM", () => bot.stop("SIGTERM"));
}

function startHeartbeat() {
  console.log("Heartbeat disabled (permanently)");
  return;
}

/**
 * Gem Confirmation Checker
 * Re-checks gems after 10 minutes and sends confirmation alerts to Smart Money channel
 */
async function checkGemConfirmations() {
  if (!Config.SMART_MONEY_CHANNEL_ID) {
    console.log("⚠️ Smart Money channel ID not configured, skipping confirmation checks");
    return;
  }

  const mainChannelId = Config.CHANNEL_ID || "-1003579040339";
  const gemsToCheck = getGemsForConfirmationCheck(mainChannelId);

  if (gemsToCheck.length === 0) {
    // Log for debugging
    const allEntries = readEntries();
    const now = Date.now();
    const recentEntries = allEntries.filter(e => e.channelId === mainChannelId && (now - e.recordedAt) < 15 * 60 * 1000);
    if (recentEntries.length > 0) {
      console.log(`⏳ Found ${recentEntries.length} tracked gem(s), but none are 10+ minutes old yet`);
      recentEntries.forEach(e => {
        const ageMin = Math.floor((now - e.recordedAt) / 60000);
        console.log(`   - ${e.symbol || e.tokenMint.slice(0, 8)}: ${ageMin} minutes old`);
      });
    }
    return; // No gems to check
  }

  console.log(`🔍 Checking ${gemsToCheck.length} gem(s) for confirmation...`);

  for (const initial of gemsToCheck) {
    try {
      console.log(`  Checking ${initial.symbol || initial.tokenMint.slice(0, 8)}...`);

      const tokenMint = new PublicKey(initial.tokenMint);
      const poolPk = null; // We don't store pool address in initial state, try to find it
      
      // Re-evaluate gem score
      const currentGemScore = await evaluateTokenV2(
        solanaConnection,
        tokenMint,
        poolPk,
        initial.symbol || initial.tokenMint,
        initial.tokenName || initial.symbol || initial.tokenMint,
        null, // blockTime - we don't have it stored
        initial.source || "confirmation_check",
        0, // quoteValue - will be fetched during evaluation
        [],
        undefined,
        rpcLimiter
      );

      // Try to fetch current price with Birdeye prioritized, then DexScreener/FDV
      const priceData = await fetchTokenPriceData(initial.tokenMint, {
        supply: initial.supply,
        marketCapUsd: initial.marketCapUsd,
      });
      let currentPriceUsd = priceData.priceUsd;
      let priceSol = priceData.priceSol;
      let priceSource = priceData.priceSource;

      if (currentPriceUsd === undefined && initial.priceUsd !== undefined) {
        currentPriceUsd = initial.priceUsd;
        priceSource = "Fallback";
        if (priceData.solPriceUsd && priceData.solPriceUsd > 0) {
          priceSol = initial.priceUsd / priceData.solPriceUsd;
        }
        console.log(
          `  ⚠️ WARNING: Using initial price as fallback (price may not be updated): $${currentPriceUsd.toFixed(6)}`
        );
      } else if (currentPriceUsd !== undefined) {
        console.log(
          `  💰 Fetched price from ${priceSource}: $${currentPriceUsd.toFixed(6)}${
            priceSol ? ` (${priceSol.toFixed(6)} SOL)` : ""
          }`
        );
      }

      if (currentPriceUsd === undefined) {
        console.log("  ⚠️ Unable to determine updated price for this gem");
      }

      // Check confirmation conditions
      const checkResult = checkConfirmationConditions(
        initial,
        currentGemScore,
        currentPriceUsd
      );

      // Log detailed comparison
      console.log(`  📊 Score: ${initial.gemScore} → ${currentGemScore.totalScore} (Δ${checkResult.scoreDelta?.toFixed(1) || "N/A"})`);
      console.log(
        `  💰 Price: $${initial.priceUsd?.toFixed(6) || "N/A"} → $${currentPriceUsd?.toFixed(6) || "N/A"}${
          priceSol ? ` (${priceSol.toFixed(6)} SOL)` : ""
        } (${checkResult.priceChangePercent ? (checkResult.priceChangePercent >= 0 ? "+" : "") + checkResult.priceChangePercent.toFixed(2) + "%" : "N/A"})`
      );
      console.log(`  ✅ All categories improved: ${checkResult.allCategoriesImproved}`);

      if (checkResult.confirmed) {
        console.log(`  ✅ CONFIRMED: ${initial.symbol || initial.tokenMint.slice(0, 8)}`);
        
        // Prepare market data for confirmation alert
        const marketData: MarketData = {
          tokenName: initial.tokenName,
          tokenSymbol: initial.symbol,
          priceUsd: currentPriceUsd,
          priceSol,
          solPriceUsd: priceData.solPriceUsd,
          marketCapUsd: undefined, // Can be enhanced
          liquidityUsd: undefined, // Can be enhanced
          links: {
            birdeye: `https://birdeye.so/token/${initial.tokenMint}?chain=solana`,
            dexscreener: `https://dexscreener.com/solana/${initial.tokenMint}`,
            solscan: `https://solscan.io/token/${initial.tokenMint}`,
            rugcheck: `https://rugcheck.xyz/tokens/${initial.tokenMint}`,
          },
        };

        // Format and send confirmation alert
        const confirmationAlert = formatGemConfirmationAlert(
          initial,
          currentGemScore,
          marketData,
          checkResult
        );

        await bot.telegram.sendMessage(
          Config.SMART_MONEY_CHANNEL_ID,
          confirmationAlert,
          {
            parse_mode: "HTML",
          }
        );

        console.log(`  📤 Confirmation alert sent to Smart Money channel`);

        // Remove from tracker to avoid re-checking
        removeFromTracker(initial.tokenMint);
      } else {
        console.log(`  ❌ Not confirmed: ${checkResult.reasons.join(", ")}`);
        // Remove from tracker even if not confirmed to avoid re-checking
        removeFromTracker(initial.tokenMint);
      }

      // Rate limiting delay
      await new Promise((resolve) => setTimeout(resolve, 1000));
    } catch (error: any) {
      console.warn(`  ⚠️ Error checking ${initial.tokenMint}: ${error.message}`);
      // Remove from tracker on error to avoid infinite retries
      removeFromTracker(initial.tokenMint);
    }
  }
}

function startGemConfirmationChecker() {
  if (!Config.SMART_MONEY_CHANNEL_ID) {
    console.log("⚠️ Smart Money channel ID not configured, confirmation checker disabled");
    return;
  }

  console.log("✅ Gem confirmation checker started");
  console.log(`   Checking every minute for gems from 10 minutes ago`);
  console.log(`   Smart Money channel: ${Config.SMART_MONEY_CHANNEL_ID}`);
  console.log(`   Main channel ID: ${Config.CHANNEL_ID || "-1003579040339"}`);
  
  // Log current tracked gems
  const allEntries = readEntries();
  const mainChannelId = Config.CHANNEL_ID || "-1003579040339";
  const trackedGems = allEntries.filter(e => e.channelId === mainChannelId);
  console.log(`   Currently tracking ${trackedGems.length} gem(s) from main channel`);
  if (trackedGems.length > 0) {
    const now = Date.now();
    trackedGems.slice(-5).forEach(e => {
      const ageMin = Math.floor((now - e.recordedAt) / 60000);
      console.log(`     - ${e.symbol || e.tokenMint.slice(0, 8)}: ${ageMin} minutes old (score: ${e.gemScore})`);
    });
  }

  // Check every minute
  setInterval(() => {
    checkGemConfirmations().catch((e) =>
      console.warn("Confirmation check error:", e)
    );
  }, 60 * 1000); // 1 minute

  // Run initial check after 11 minutes (to catch any gems that are already 10+ minutes old)
  setTimeout(() => {
    checkGemConfirmations().catch((e) =>
      console.warn("Initial confirmation check error:", e)
    );
  }, 11 * 60 * 1000);
}

type DexWatch = {
  name: string;
  program: PublicKey;
};

const ALL_DEX_WATCHES: Record<string, DexWatch> = {
  raydium: { name: "Raydium", program: RAYDIUM_AUTHORITY },
  orca: { name: "Orca", program: ORCA_WHIRLPOOL_PROGRAM },
  pumpfun: { name: "Pump.fun", program: PUMPFUN_PROGRAM },
  pumpswap: { name: "PumpSwap", program: PUMPSWAP_PROGRAM },
  raydium_amm: { name: "Raydium AMM", program: RAYDIUM_POOL },
  raydium_clmm: { name: "Raydium CLMM", program: RAYDIUM_CLMM_PROGRAM },
  raydium_cpmm: { name: "Raydium CPMM", program: RAYDIUM_CPMM_PROGRAM },
  raydium_launchpad: { name: "Raydium Launchpad", program: RAYDIUM_LAUNCHPAD_PROGRAM },
  meteora_amm: { name: "Meteora AMM", program: METEORA_AMM_PROGRAM },
  meteora_dlmm: { name: "Meteora DLMM", program: METEORA_DLMM_PROGRAM },
  meteora_damm_v2: { name: "Meteora DAMM V2", program: METEORA_DAMM_V2_PROGRAM },
  meteora_dbc: { name: "Meteora DBC", program: METEORA_DBC_PROGRAM },
  moonshot: { name: "Moonshot", program: MOONSHOT_PROGRAM },
  heaven: { name: "Heaven.xyz", program: HEAVEN_PROGRAM },
  sugar: { name: "Sugar", program: SUGAR_PROGRAM },
  boop_fun: { name: "Boop.fun", program: BOOP_FUN_PROGRAM },
};

function isLikelyPublicRpc(rpcUrl: string) {
  const u = (rpcUrl || "").toLowerCase();
  return (
    u.includes("api.mainnet-beta.solana.com") ||
    u.includes("solana.com") ||
    u.includes("devnet.solana.com") ||
    u.includes("testnet.solana.com")
  );
}

function parseEnabledDexes() {
  const raw = (Config.ENABLE_DEXES || "raydium").toLowerCase();
  const requested = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const unique = Array.from(new Set(requested));
  let valid = unique.filter((k) => ALL_DEX_WATCHES[k]);
  const filterRaw = Config.SOURCE_FILTER || "";
  if (filterRaw) {
    const filterList = Array.from(
      new Set(
        filterRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    if (filterList.length > 0) {
      const filtered = valid.filter((k) => filterList.includes(k));
      if (filtered.length > 0) {
        valid = filtered;
      }
    }
  }
  const rpc = Config.RPC_CONNECTION || clusterApiUrl("mainnet-beta");

  // Default safety: if user tries multi-dex on public RPC, fall back to Raydium unless forced.
  if (valid.length > 1 && isLikelyPublicRpc(rpc) && Config.FORCE_MULTI_DEX !== "1") {
    console.warn(
      `ENABLE_DEXES=${raw} but RPC looks public (${rpc}). Falling back to raydium only to avoid 429. ` +
        "Use a private RPC or set FORCE_MULTI_DEX=1."
    );
    return [ALL_DEX_WATCHES.raydium];
  }

  if (valid.length === 0) return [ALL_DEX_WATCHES.raydium];
  return valid.map((k) => ALL_DEX_WATCHES[k]);
}

// Basic rate limiting / de-dup to avoid hammering RPC with getParsedTransaction.
const SEEN_SIG_TTL_MS = 5 * 60 * 1000;
const seenSigs = new Map<string, number>();
let inFlightTxFetches = 0;
const MAX_IN_FLIGHT_TX_FETCHES = 2;

function markSeen(signature: string) {
  const now = Date.now();
  seenSigs.set(signature, now);
}

function wasSeenRecently(signature: string) {
  const now = Date.now();
  const ts = seenSigs.get(signature);
  if (!ts) return false;
  if (now - ts > SEEN_SIG_TTL_MS) {
    seenSigs.delete(signature);
    return false;
  }
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [sig, ts] of seenSigs.entries()) {
    if (now - ts > SEEN_SIG_TTL_MS) seenSigs.delete(sig);
  }
}, 60_000).unref?.();

function txIncludesProgram(txn: any, program: PublicKey): boolean {
  try {
    const ixs: any[] = txn?.transaction?.message?.instructions || [];
    const pid = program.toBase58();
    return ixs.some((ix) => {
      // PartiallyDecodedInstruction has programId: PublicKey
      if (ix?.programId?.toBase58) return ix.programId.toBase58() === pid;
      // Some shapes expose programId as string
      if (typeof ix?.programId === "string") return ix.programId === pid;
      return false;
    });
  } catch {
    return false;
  }
}

function extractWsolPairFromPostTokenBalances(txn: any) {
  const post: any[] = txn?.meta?.postTokenBalances || [];
  if (!post || post.length < 2) return null;

  // Find first pair containing wSOL + some other token.
  const wsol = post.find((b) => b?.mint === WRAPPED_SOL);
  if (!wsol) return null;
  const other = post.find((b) => b?.mint && b.mint !== WRAPPED_SOL);
  if (!other) return null;

  return { tokenA: other, tokenB: wsol };
}

let lastRaydiumSeenSig: string | null = null;

async function pollRaydium() {
  try {
    const sigs = await rpcLimiter.run(() =>
      solanaConnection.getSignaturesForAddress(RAYDIUM_AUTHORITY, { limit: 20 }, "confirmed")
    );
    if (!sigs || sigs.length === 0) return;

    // On first run, just prime the cursor to "now" to avoid backfilling history (which can trigger 429).
    if (!lastRaydiumSeenSig) {
      lastRaydiumSeenSig = sigs[0].signature || null;
      return;
    }

    const ordered = [...sigs].reverse(); // oldest -> newest
    const newOnes: string[] = [];
    for (const s of ordered) {
      const sig = s.signature;
      if (!sig) continue;
      if (lastRaydiumSeenSig && sig === lastRaydiumSeenSig) {
        newOnes.length = 0; // everything before this already processed
      } else {
        newOnes.push(sig);
      }
    }

    // Track newest signature for next poll
    lastRaydiumSeenSig = sigs[0].signature || lastRaydiumSeenSig;

    // Hard cap per poll to avoid hammering RPC.
    for (const sig of newOnes.slice(-3)) {
      if (wasSeenRecently(sig)) continue;
      markSeen(sig);

      const txn = await rpcLimiter.run(() =>
        solanaConnection.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0 })
      );
      if (!txn) continue;

      const logs: string[] = txn?.meta?.logMessages || [];
      if (!logs.some((l) => l.includes("Program log: initialize2:"))) continue;

      // wSOL-pair is optional; if missing, fallback to first two postTokenBalances.
      const post: any[] = txn?.meta?.postTokenBalances || [];
      if (!post || post.length < 2) continue;
      const pair = extractWsolPairFromPostTokenBalances(txn);
      const tokenA = pair?.tokenA ?? post[0];
      const tokenB = pair?.tokenB ?? post[1];

      const blockTime = txn.blockTime || null; // Unix timestamp (seconds)
      // Extract pool address from transaction accounts (usually the first writable account)
      const accounts = txn?.transaction?.message?.accountKeys || [];
      const poolAddress = accounts.find((acc: any) => {
        // Pool is usually a writable account that's not the program
        return acc && acc.writable && acc.pubkey && acc.pubkey.toBase58() !== RAYDIUM_AUTHORITY.toBase58();
      })?.pubkey?.toBase58() || null;
      const token = new TokenData(tokenA, tokenB, "Raydium", blockTime, poolAddress);
      await token.fetchBaseInfo();
    }
  } catch (e) {
    if (process.env.DEBUG_LOGS === "1") console.warn("pollRaydium error:", e);
  }
}

function startRaydiumPolling() {
  // Prime last signature so we don't spam old history on boot.
  pollRaydium().catch(() => {});
  setInterval(() => pollRaydium().catch(() => {}), 15_000);
  console.log("Raydium polling enabled (every 15s)");
}

const watchDexes = () => {
  console.log("Websocket Running");
  const enabled = parseEnabledDexes();
  console.log("Enabled DEX watchers:", enabled.map((d) => d.name).join(", "));

  if (Config.USE_POLLING === "1") {
    // Most stable mode (avoids WS 429). For now we only poll Raydium.
    startRaydiumPolling();
    return;
  }

  for (const dex of enabled) {
  solanaConnection.onLogs(
      dex.program,
    ({ logs, err, signature }) => {
        if (err) {
          if (process.env.DEBUG_LOGS === "1") console.warn(`[${dex.name}] onLogs error:`, err);
          return;
        }
        if (!signature) return;
        if (wasSeenRecently(signature)) return;

        // Cheap pre-filter: avoid RPC calls unless logs look like an init/create event.
        const joined = (logs || []).join("\n");
        const looksInteresting =
          joined.includes("initialize") ||
          joined.includes("Initialize") ||
          joined.includes("create") ||
          joined.includes("Create") ||
          joined.includes("Program log: initialize2:");
        if (!looksInteresting) return;

        if (inFlightTxFetches >= MAX_IN_FLIGHT_TX_FETCHES) return;

        markSeen(signature);
        inFlightTxFetches += 1;
        fetchLiquidityMarket(signature, dex)
          .catch((e) => console.warn(`[${dex.name}] fetchLiquidityMarket error:`, e))
          .finally(() => {
            inFlightTxFetches = Math.max(0, inFlightTxFetches - 1);
          });
      },
      "processed"
    );
  }
};

const sleep = async (ms: number) => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

const fetchLiquidityMarket = async (signature: string, dex: DexWatch) => {
  try {
    const txn = await rpcLimiter.run(() =>
      solanaConnection.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0 })
    );
    if (!txn) return;

    // Hard gate: ensure the transaction actually called the DEX program (reduces false-positives).
    if (!txIncludesProgram(txn, dex.program)) return;

    // Extract the wSOL pair from postTokenBalances; if not present we skip (keeps output consistent).
    const pair = extractWsolPairFromPostTokenBalances(txn);
    if (!pair) return;
    const tokenA = pair.tokenA;
    const tokenB = pair.tokenB;

    //check pooled token is not null
    
    if (tokenA.uiTokenAmount.amount === null || tokenB.uiTokenAmount.uiAmount === null) {
        console.log('found null token amount, transaction failed prolly');
        return;
    }

    //send data to TokenData
    const blockTime = txn.blockTime || null; // Unix timestamp (seconds)
    // Extract pool address from transaction accounts (usually the first writable account)
    const accounts = txn?.transaction?.message?.accountKeys || [];
    const poolAddress = accounts.find((acc: any) => {
      // Pool is usually a writable account that's not the program
      return acc && acc.writable && acc.pubkey && acc.pubkey.toBase58() !== dex.program.toBase58();
    })?.pubkey?.toBase58() || null;
    const token = new TokenData(tokenA, tokenB, dex.name, blockTime, poolAddress)
    token.fetchBaseInfo()
  } catch (err) {
    //
  }

}

class TokenData {
  private tokenA: TokenInfo;
  private tokenB: TokenInfo;
  public quoteToken: string;
  public baseToken: string;
  public quoteAmount: string;
  public baseAmount: string;
  private connection: Connection;
  public baseName: string;
  public baseSymbol: string;
  public baseInfo: string;
  public baseSupply: number | any;
  public mintAuthorityAddress: string;
  public freezeAuthorityAddress: string;
  public mutableMeta: string;
  private mint: PublicKey;
  private holdersInfo: string;
  public solPrice: number;
  public quoteValue: number;
  public baseValue: number;
  private source: string;
  private blockTime: number | null;
  public poolAddress: string | null;
  private topHoldersList: Array<{ address: string; percent: number }> = [];
  private liquidityUsd = 0;
  private basePriceUsd = 0;
  private marketCapUsd = 0;
  private topHoldersList: Array<{ address: string; percent: number }> = [];
  private liquidityUsd = 0;
  private basePriceUsd = 0;
  private marketCapUsd = 0;
  constructor(tokenAObject: TokenInfo, tokenBObject: TokenInfo, source: string, blockTime: number | null = null, poolAddress: string | null = null) {
    this.tokenA = tokenAObject
    this.tokenB = tokenBObject
    this.source = source
    this.blockTime = blockTime
    this.poolAddress = poolAddress
    this.connection = new Connection(Config.RPC_CONNECTION)
  }

  async checkQuoteToken() {
    try {
      if (this.tokenA.mint === WRAPPED_SOL) {
        this.quoteToken = this.tokenA.mint
        this.quoteAmount = formatTokenSupply(this.tokenA.uiTokenAmount.uiAmount)
        // Our logic for working with single price 
        this.quoteValue = this.tokenA.uiTokenAmount.uiAmount
        this.baseToken = this.tokenB.mint
        this.baseAmount = formatTokenSupply(this.tokenB.uiTokenAmount.uiAmount)
        // Our logic for working with single price 
        this.baseValue = this.tokenB.uiTokenAmount.uiAmount
      } else {
        this.quoteToken = this.tokenB.mint
        this.quoteAmount = formatTokenSupply(this.tokenB.uiTokenAmount.uiAmount)
        // Our logic for working with single price 
        this.quoteValue = this.tokenB.uiTokenAmount.uiAmount
        this.baseToken = this.tokenA.mint
        this.baseAmount = formatTokenSupply(this.tokenA.uiTokenAmount.uiAmount)
        // Our logic for working with single price 
        this.baseValue = this.tokenA.uiTokenAmount.uiAmount
      }
      this.mint = new PublicKey(this.baseToken)
    } catch {
      //
    }
  }

  async fetchTokenSupply() {
    try {
      const supply = await rpcLimiter.run(() =>
        this.connection.getTokenSupply(new PublicKey(this.baseToken), "confirmed")
      );
      this.baseSupply = supply.value.uiAmount
    } catch {
      //
    }
  }

  async fetchTopHolders() {
    try {
      let holdersInfo = "🐋 Holders\n"
      const topHolders = await rpcLimiter.run(() =>
        this.connection.getTokenLargestAccounts(this.mint, "finalized")
      );
      const top = topHolders.value.slice(0, 6);
      this.topHoldersList = top.map(acct => ({
        address: acct.address.toBase58(),
        percent: parseFloat(calculatePercentage(this.baseSupply, acct.uiAmount)) || 0,
      }));
      top.forEach(acct => {
        holdersInfo += `<a href="https://solscan.io/account/${acct.address.toBase58()}"> ${truncateAddress(acct.address.toBase58())} (${calculatePercentage(this.baseSupply, acct.uiAmount)}%)</a>\n`
      })
      this.holdersInfo = holdersInfo;
    }
    catch {
      //
    }
  }

  async priceQuote() {
    try {
      const usd = await getSolUsdPrice();
      if (usd != null) this.solPrice = usd;
    }
    catch {
      //
    }
  }

  async fetchBaseInfo() {
    try {
      if (this.tokenA.uiTokenAmount.amount === null || this.tokenB.uiTokenAmount.uiAmount === null) {
        console.log('found null token amount, transaction failed prolly');
        return;
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const ageSec = this.blockTime ? nowSec - this.blockTime : 0;
      if (Config.MIN_POOL_AGE_SEC > 0 && ageSec < Config.MIN_POOL_AGE_SEC) {
        console.log(`⏳ Pool too new (${ageSec}s), waiting ${Config.MIN_POOL_AGE_SEC}s before alerting.`);
        return;
      }
          const setInfo = await this.checkQuoteToken()
          const supply = await this.fetchTokenSupply()
          const holders = await this.fetchTopHolders()
          let price = await this.priceQuote()

      const meta = await fetchTokenMetadata(this.baseToken);
      this.baseName = meta?.name || "";
      this.baseSymbol = meta?.symbol || "";
      this.mutableMeta = meta?.isMutable ? "Yes ⛔️" : "No ✅";

      // Mint authority + freeze authority from parsed mint account.
      const mintInfo = await rpcLimiter.run(() =>
        this.connection.getParsedAccountInfo(new PublicKey(this.baseToken), "confirmed")
      );
      const parsed: any = mintInfo.value?.data;
      const info = parsed?.parsed?.info;
      this.mintAuthorityAddress = info?.mintAuthority ? "Yes ⛔️" : "No ✅";
      this.freezeAuthorityAddress = info?.freezeAuthority ? "Yes ⛔️" : "No ✅";

      // Optional description from metadata uri JSON (if reachable)
      if (meta?.uri) {
        const json = await fetchJsonWithTimeout(meta.uri);
        this.baseInfo = json?.description || "";
      } else {
        this.baseInfo = "";
      }

      //some logic perform
      const liquidtyValue = checkValues(this.quoteValue, this.solPrice)
      const _basePrice = checkTokenPrice(this.baseValue, this.quoteValue, this.solPrice)
      const mcap = (_basePrice * this.baseValue).toLocaleString(undefined, { maximumFractionDigits: 2 })
      const liquidityUsd = this.quoteValue * (this.solPrice || 0);
      const basePriceUsd = _basePrice;
      const marketCapUsd = basePriceUsd * this.baseValue;
      this.liquidityUsd = liquidityUsd;
      this.basePriceUsd = basePriceUsd;
      this.marketCapUsd = Number.isFinite(marketCapUsd) ? marketCapUsd : 0;

      let basePrice = _basePrice.toLocaleString(undefined, { maximumFractionDigits: 8 })

      // Format time created
      let timeCreated = "";
      if (this.blockTime != null) {
        try {
          const date = new Date(this.blockTime * 1000); // Convert Unix seconds to milliseconds
          const timezone = Config.TIMEZONE || 'UTC';
          // Format: YYYY-MM-DD HH:MM:SS (timezone)
          const formatted = date.toLocaleString('en-US', {
            timeZone: timezone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
          });
          timeCreated = `\n⏰ Time created: ${formatted} (${timezone})`;
        } catch (e) {
          // Fallback to UTC if timezone parsing fails
          const date = new Date(this.blockTime * 1000);
          timeCreated = `\n⏰ Time created: ${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
        }
      }

      let msg = `[Source: ${this.source}]${timeCreated}\n${this.baseName} → (${this.baseSymbol})\n\nMeta™\nBase: ${this.baseAmount} ${this.baseName}\nQuote: ${this.quoteAmount} SOL → ($${liquidtyValue})\n\n`
      msg += `Token Mint → ${formatTokenSupply(this.baseSupply)} ${this.baseName}\nPrice ${this.baseName} → ($${basePrice})\nMarketCap → ($${mcap})\n\n${this.baseInfo}\n\n`
      msg += this.holdersInfo
      // Add pool address after Holders section
      if (this.poolAddress) {
        msg += `\n🏊 Pool Address: <code>${this.poolAddress}</code>\n`
        msg += `<a href="https://solscan.io/account/${this.poolAddress}">View Pool on Solscan</a>\n`
      }
      msg += `\n🔒 Risks\nMint Authority → ${this.mintAuthorityAddress}\nFreeze Authority → ${this.freezeAuthorityAddress}\nMutable Metadata → ${this.mutableMeta} `
      msg += `\n<a href="https://birdeye.so/token/${this.baseToken}?chain=solana">Birdeye</a> → <a href="http://raydium.io/swap/?inputCurrency=sol&outputCurrency=${this.baseToken}&fixed=in">Raydium</a> → <a href="https://dexscreener.com/solana/${this.baseToken}">Dexscreen</a> → <a href="https://rugcheck.xyz/tokens/${this.baseToken}">Rug Check</a>`
      let alertMessage = msg;
      if (Config.USE_UX_ALERT_FORMAT_V2 === "1") {
        try {
          const tokenMint = new PublicKey(this.baseToken);
          const poolPk = this.poolAddress ? new PublicKey(this.poolAddress) : null;
          const gemScoreBase = await evaluateTokenV2(
            this.connection,
            tokenMint,
            poolPk,
            this.baseSymbol || this.baseToken,
            this.baseName || this.baseSymbol || this.baseToken,
            this.blockTime,
            this.source,
            this.quoteValue,
            [],
            undefined,
            rpcLimiter
          );
          const softenBonus = Math.round((Config.SCORING_SOFTEN_FACTOR || 0) * 100);
          const boostedTotal = Math.min(100, gemScoreBase.totalScore + softenBonus);
          const gemScore = { ...gemScoreBase, totalScore: boostedTotal };
          visualizeScoreBreakdown(gemScore);
          const ageMinutes = this.blockTime ? Math.floor((Date.now() / 1000 - this.blockTime) / 60) : 0;
          const extended = convertToExtended(gemScore, {
            tokenName: this.baseName,
            tokenSymbol: this.baseSymbol,
            source: this.source,
            ageMinutes,
          });
          const sniperWindow = getSniperWindow(gemScore, ageMinutes);
          const expectedOutcome = getExpectedOutcome(gemScore, ageMinutes);
          const priceData = await fetchTokenPriceData(this.baseToken, {
            supply: this.baseSupply,
            marketCapUsd: this.marketCapUsd,
          });

          const marketData: MarketData = {
            tokenName: this.baseName,
            tokenSymbol: this.baseSymbol,
            priceUsd: priceData.priceUsd ?? this.basePriceUsd,
            priceSol: priceData.priceSol,
            solPriceUsd: priceData.solPriceUsd ?? this.solPrice ?? undefined,
            marketCapUsd: this.marketCapUsd || undefined,
            liquidityUsd: this.liquidityUsd || undefined,
            supply: this.baseSupply || undefined,
            mintAuthority: /no/i.test(this.mintAuthorityAddress || ""),
            freezeAuthority: /no/i.test(this.freezeAuthorityAddress || ""),
            lpBurned: false,
            topHoldersPercent: this.topHoldersList[0]?.percent || undefined,
            links: {
              birdeye: `https://birdeye.so/token/${this.baseToken}?chain=solana`,
              dexscreener: `https://dexscreener.com/solana/${this.baseToken}`,
              solscan: this.poolAddress
                ? `https://solscan.io/account/${this.poolAddress}`
                : `https://solscan.io/token/${this.baseToken}`,
              rugcheck: `https://rugcheck.xyz/tokens/${this.baseToken}`,
            },
          };
          const recordedPriceUsd = marketData.priceUsd ?? this.basePriceUsd;

          appendGemStat({
            tokenMint: this.baseToken,
            tokenName: this.baseName,
            symbol: this.baseSymbol,
            source: this.source,
            priceUsd: recordedPriceUsd,
            liquidityUsd: this.liquidityUsd,
            marketCapUsd: this.marketCapUsd,
            supply: this.baseSupply,
            topHolderPercent: marketData.topHoldersPercent,
            gemScore: gemScore.totalScore,
            verdict: extended.verdict,
            ageMinutes: gemScore.metadata.ageMinutes,
          });
          
          // Record initial state for confirmation tracking
          recordInitialGemState(
            gemScore,
            this.baseToken,
            this.baseName,
            this.baseSymbol,
            this.source,
            recordedPriceUsd,
            this.liquidityUsd,
            this.marketCapUsd,
            this.baseSupply,
            Config.CHANNEL_ID
          );
          
          alertMessage = formatTelegramAlertV2(extended, marketData, sniperWindow, expectedOutcome);
        } catch (error: any) {
          console.warn("UX V2 alert fallback:", error?.message || error);
        }
      }
      console.log(alertMessage)
      const keyboard = [
        [
          Markup.button.url(
            "New Mint",
            "https://t.me/newlymint"
          )
        ],
      ];
      await bot.telegram.sendMessage(
        Config.CHANNEL_ID,
        alertMessage,
        {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: keyboard,
          },
        }
      )
      
      // Auto-trading: Check entry conditions and execute trade if eligible (TEST MODE)
      // Buy as early as possible - minimal delay to ensure basic data is ready
      if (Config.TRADING_ENABLED && Config.TRADING_PRIVATE_KEY) {
        setTimeout(async () => {
          try {
            console.log(`🤖 [TEST MODE] Checking entry conditions for ${this.baseSymbol || this.baseToken}...`);
            await checkAndExecuteTrade(this);
          } catch (e) {
            console.warn("Auto-trading error:", e);
          }
        }, 500); // Minimal delay: 500ms to ensure basic data is ready, buy ASAP
      }
    }
    catch (err) {
      //console.log(err)
    }
  }
}

// ==================== AUTO-TRADING MODULE (TEST MODE) ====================

let tradingWallet: Keypair | null = null;
let dailyPnL = 0;
let lastTradeTime = 0;
type ActivePosition = {
  tokenMint: string;
  amountSOL: number; // remaining cost-basis in SOL (best-effort)
  entryPrice: number; // legacy (historically treated as USD in some reports). Keep for backward compatibility.
  entryPriceSol?: number; // SOL per token (used for x2/x3... logic)
  poolAddress?: string;
  preferredAmmKey?: string;
  preferredDex?: string;
  market?: string;
  // DCA / risk management state
  peakMultiple?: number; // peak (priceSol / entryPriceSol) observed since entry
  soldAtMultiples?: Record<string, boolean>; // e.g. { "2": true, "3": true }
  trailingStopSoldAll?: boolean;
  // Volume spike & holders drop tracking
  baselineVolume24h?: number; // USD volume 24h when bought
  baselineHolders?: number; // holder count when bought
  lastVolumeCheck?: number; // timestamp of last volume check
  lastHoldersCheck?: number; // timestamp of last holders check
  volumeSpikeDetected?: boolean; // flag if volume spike was detected
  holdersDropDetected?: boolean; // flag if holders drop was detected
};
const activePositions = new Map<string, ActivePosition>();
// Map to store token mint -> pool address for price lookup
const tokenPoolMap = new Map<string, string>();
let testTradeDone = false;
// Persist in the same directory as this script (avoid cwd-dependent paths).
const __filename = fileURLToPath(import.meta.url);
const __basedir = path.dirname(__filename);
const POOLS_DATA_FILE = path.join(__basedir, "pools_data.json");
const POSITIONS_DATA_FILE = path.join(__basedir, "active_positions.json");

// Load pools data from file
function loadPoolsData() {
  try {
    if (fs.existsSync(POOLS_DATA_FILE)) {
      const data = JSON.parse(fs.readFileSync(POOLS_DATA_FILE, 'utf-8'));
      if (data && typeof data === 'object') {
        Object.entries(data).forEach(([mint, poolAddress]) => {
          if (typeof poolAddress === 'string') {
            tokenPoolMap.set(mint, poolAddress);
          }
        });
        console.log(`📂 Loaded ${tokenPoolMap.size} pool addresses from ${POOLS_DATA_FILE}`);
      }
    }
  } catch (e: any) {
    console.warn(`⚠️ Failed to load pools data: ${e.message}`);
  }
}

// Save pools data to file
function savePoolsData() {
  try {
    const data: Record<string, string> = {};
    tokenPoolMap.forEach((poolAddress, mint) => {
      data[mint] = poolAddress;
    });
    fs.writeFileSync(POOLS_DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e: any) {
    console.warn(`⚠️ Failed to save pools data: ${e.message}`);
  }
}

// Save active positions to file
function saveActivePositions() {
  try {
    const data: Record<string, any> = {};
    activePositions.forEach((position, mint) => {
      data[mint] = position;
    });
    fs.writeFileSync(POSITIONS_DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e: any) {
    console.warn(`⚠️ Failed to save active positions: ${e.message}`);
  }
}

// Load active positions from file
function loadActivePositions() {
  try {
    if (fs.existsSync(POSITIONS_DATA_FILE)) {
      const data = JSON.parse(fs.readFileSync(POSITIONS_DATA_FILE, 'utf-8'));
      if (data && typeof data === 'object') {
        Object.entries(data).forEach(([mint, pos]: [string, any]) => {
          activePositions.set(mint, pos);
        });
        console.log(`📂 Loaded ${activePositions.size} active positions from ${POSITIONS_DATA_FILE}`);
      }
    }
  } catch (e: any) {
    console.warn(`⚠️ Failed to load active positions: ${e.message}`);
  }
}

// Initialize trading wallet
function initTradingWallet() {
  if (!Config.TRADING_PRIVATE_KEY) return null;
  try {
    const secretKey = bs58.decode(Config.TRADING_PRIVATE_KEY);
    return Keypair.fromSecretKey(secretKey);
  } catch (e) {
    console.warn("Failed to initialize trading wallet:", e);
    return null;
  }
}

// Check entry conditions (TEST MODE - minimal checks)
function checkEntryConditions(tokenData: TokenData): boolean {
  try {
    // --- Configurable filters (from analysis of >=5x group) ---
    const minQuoteSol = Number(process.env.BUY_FILTER_MIN_QUOTE_SOL || 30);
    const maxTop1 = Number(process.env.BUY_FILTER_MAX_TOP1_PCT || 30);
    const maxTop3 = Number(process.env.BUY_FILTER_MAX_TOP3_PCT || 60);
    const requireMintRevoked = (process.env.BUY_FILTER_REQUIRE_MINT_REVOKED || '1') === '1';
    const requireFreezeRevoked = (process.env.BUY_FILTER_REQUIRE_FREEZE_REVOKED || '1') === '1';
    const requireImmutableMeta = (process.env.BUY_FILTER_REQUIRE_IMMUTABLE_META || '1') === '1';
    const requireSwapActivity = (process.env.BUY_FILTER_REQUIRE_SWAP_ACTIVITY || '1') === '1';

    // 1) Timing (still keep early sniping window)
    const poolAge = (tokenData as any).blockTime ? (Date.now() / 1000 - (tokenData as any).blockTime) : Infinity;
    const maxAge = Number(process.env.BUY_FILTER_MAX_POOL_AGE_SEC || 60);
    if (poolAge > maxAge) {
      console.log(`❌ Entry check failed: Pool too old (${Math.floor(poolAge)}s, max ${maxAge}s)`);
      return false;
    }

    // 2) Daily loss + max positions
    if (dailyPnL <= -Config.TRADING_DAILY_LOSS_LIMIT) {
      console.log(`❌ Entry check failed: Daily loss limit reached (${dailyPnL.toFixed(4)} SOL)`);
      return false;
    }
    if (activePositions.size >= Config.TRADING_MAX_POSITIONS) {
      console.log(`❌ Entry check failed: Max positions reached (${activePositions.size}/${Config.TRADING_MAX_POSITIONS})`);
      return false;
    }

    // 3) Quote liquidity filter
    const quoteSol = Number((tokenData as any).quoteValue ?? NaN);
    if (!Number.isFinite(quoteSol)) {
      console.log('❌ Entry check failed: Missing quote liquidity (quoteValue)');
      return false;
    }
    if (quoteSol < minQuoteSol) {
      console.log(`❌ Entry check failed: Quote liquidity too low (${quoteSol.toFixed(2)} SOL < ${minQuoteSol} SOL)`);
      return false;
    }

    // 4) Holder concentration filter (parse from holdersInfo string)
    const holdersInfo: string = (tokenData as any).holdersInfo || '';
    const percents = Array.from(holdersInfo.matchAll(/\((\d+(?:\.\d+)?)%\)/g))
      .map((m: any) => Number(m[1]))
      .filter((n: any) => Number.isFinite(n));
    const top1 = percents.length ? percents[0] : NaN;
    const top3 = percents.length >= 3 ? (percents[0] + percents[1] + percents[2]) : NaN;
    if (Number.isFinite(top1) && top1 > maxTop1) {
      console.log(`❌ Entry check failed: Top1 too high (${top1.toFixed(2)}% > ${maxTop1}%)`);
      return false;
    }
    if (Number.isFinite(top3) && top3 > maxTop3) {
      console.log(`❌ Entry check failed: Top3 too high (${top3.toFixed(2)}% > ${maxTop3}%)`);
      return false;
    }

    // 5) Risk flags
    const mintFlag = String((tokenData as any).mintAuthorityAddress || '');
    const freezeFlag = String((tokenData as any).freezeAuthorityAddress || '');
    const metaFlag = String((tokenData as any).mutableMeta || '');

    if (requireMintRevoked && !mintFlag.toLowerCase().startsWith('no')) {
      console.log(`❌ Entry check failed: Mint authority not revoked (${mintFlag})`);
      return false;
    }
    if (requireFreezeRevoked && !freezeFlag.toLowerCase().startsWith('no')) {
      console.log(`❌ Entry check failed: Freeze authority not revoked (${freezeFlag})`);
      return false;
    }
    if (requireImmutableMeta && !metaFlag.toLowerCase().startsWith('no')) {
      console.log(`❌ Entry check failed: Metadata mutable (${metaFlag})`);
      return false;
    }

    // 6) Swap activity requirement (best-effort): require non-trivial baseValue
    if (requireSwapActivity) {
      const baseVal = Number((tokenData as any).baseValue ?? NaN);
      if (!Number.isFinite(baseVal) || baseVal <= 0) {
        console.log('❌ Entry check failed: No swap activity signal (baseValue)');
        return false;
      }
    }

    console.log(
      `✅ Entry conditions passed for ${tokenData.baseSymbol || tokenData.baseToken} | quote=${quoteSol.toFixed(2)} SOL | top1=${Number.isFinite(top1) ? top1.toFixed(2) : 'N/A'}% | top3=${Number.isFinite(top3) ? top3.toFixed(2) : 'N/A'}%`
    );
    return true;
  } catch (e) {
    console.warn('Entry check error:', e);
    return false;
  }
}

// Helper: Map TokenData.source (DEX name) to vendor-solana-trade market name
function mapSourceToVendorMarket(source: string | null | undefined, poolAddress: string | null | undefined): string | null {
  if (!source) return null;
  const s = source.toLowerCase();
  // Map DEX names from TokenData.source to vendor market constants
  if (s.includes("pump") && s.includes("swap")) return "PUMP_SWAP";
  if (s.includes("pump")) return "PUMP_FUN";
  if (s.includes("heaven")) return "HEAVEN";
  if (s.includes("sugar")) return "SUGAR";
  if (s.includes("boop")) return "BOOP_FUN";
  if (s.includes("moon")) return "MOONIT";
  if (s.includes("raydium") && s.includes("clmm")) return "RAYDIUM_CLMM";
  if (s.includes("raydium") && s.includes("cpmm")) return "RAYDIUM_CPMM";
  if (s.includes("raydium") && s.includes("launch")) return "RAYDIUM_LAUNCHPAD";
  if (s.includes("raydium")) return "RAYDIUM_AMM";
  if (s.includes("meteora") && s.includes("dlmm")) return "METEORA_DLMM";
  if (s.includes("meteora") && s.includes("dbc")) return "METEORA_DBC";
  if (s.includes("meteora") && (s.includes("damm") || s.includes("v2"))) return "METEORA_DAMM_V2";
  if (s.includes("meteora") && (s.includes("v1") || s.includes("damm"))) return "METEORA_DAMM_V1";
  if (s.includes("meteora")) return "METEORA_DAMM_V2";
  if (s.includes("orca") || s.includes("whirlpool")) return "ORCA_WHIRLPOOL";
  return null;
}

// Try Bags API swap (PRIORITY #1)
async function tryBagsSwap(params: { inputMint: string; outputMint: string; inAmountRaw: string; slippageBps: number; tag: string }): Promise<{ signature?: string } | null> {
  const { inputMint, outputMint, inAmountRaw, slippageBps, tag } = params;
  try {
    if ((process.env.BAGS_ENABLED || '0') === '1' && process.env.BAGS_API_KEY && process.env.BAGS_TRADE_PATH) {
      const bags = await import('./integrations/bags.js');
      console.log(`🛍️ Trying Bags swap (${tag})...`);
      const r = await bags.bagsTrade({
        apiKey: process.env.BAGS_API_KEY,
        baseUrl: process.env.BAGS_BASE_URL || 'https://public-api-v2.bags.fm',
        tradePath: process.env.BAGS_TRADE_PATH,
        inputMint,
        outputMint,
        inAmount: inAmountRaw,
        fromAddress: tradingWallet!.publicKey.toBase58(),
        slippageBps,
      });
      const buf = Buffer.from(r.swapTransaction, 'base64');
      let tx: any;
      try { tx = VersionedTransaction.deserialize(buf); tx.sign([tradingWallet!]); } catch { tx = Transaction.from(buf); tx.sign(tradingWallet!); }
      const sig = await rpcLimiter.run(() => solanaConnection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 }));
      console.log(`✅ Bags swap success (${tag}): ${sig}`);
      return { signature: sig };
    }
  } catch (e: any) {
    console.warn(`⚠️ Bags swap failed (${tag}):`, e?.message || e);
  }
  return null;
}

// Execute buy trade using vendor-solana-trade (if DEX supported) or Jupiter API (fallback)
// Additional swap fallback: GMGN (optional via env)
async function tryExternalSwapFallback(params: { inputMint: string; outputMint: string; inAmountRaw: string; slippageBps: number; tag: string }): Promise<{ signature?: string } | null> {
  const { inputMint, outputMint, inAmountRaw, slippageBps, tag } = params;
  // GMGN
  try {
    if ((process.env.GMGN_ENABLED || '0') === '1' && process.env.GMGN_ROUTE_KEY) {
      const gmgn = await import('./integrations/gmgn.js');
      console.log(`🧩 Trying GMGN swap fallback (${tag})...`);
      await gmgn.gmgnBuildSignAndSend({
        xRouteKey: process.env.GMGN_ROUTE_KEY,
        walletSigner: { publicKey: tradingWallet!.publicKey, sign: (tx: any) => tx.sign([tradingWallet!]) },
        tokenIn: inputMint,
        tokenOut: outputMint,
        inAmount: inAmountRaw,
        slippage: Math.max(0.1, slippageBps / 100),
        isAntiMev: (process.env.GMGN_ANTI_MEV || '0') === '1',
        feeSol: process.env.GMGN_FEE_SOL ? Number(process.env.GMGN_FEE_SOL) : undefined,
      });
      return {}; // GMGN doesn't always return solana signature
    }
  } catch (e: any) {
    console.warn('⚠️ GMGN swap fallback failed:', e?.message || e);
  }
  return null;
}
async function executeBuy(tokenData: TokenData): Promise<boolean> {
  if (!tradingWallet) {
    tradingWallet = initTradingWallet();
    if (!tradingWallet) {
      console.warn("❌ Trading wallet not initialized");
      return false;
    }
  }
  
  try {
    // One-shot test mode: only allow a single BUY then disable further buys in-memory.
    if ((process.env.TEST_TRADE_ONCE || "0") === "1" && testTradeDone) {
      console.log("🧪 TEST_TRADE_ONCE is enabled and a test trade already executed — skipping BUY.");
      return false;
    }

    const amountSOL = Config.TRADING_POSITION_SIZE;
    const tokenMint = tokenData.baseToken;
    const detectedPoolAddress = (tokenData as any).poolAddress || null;
    const source = (tokenData as any).source || null;
    
    console.log(`💰 Attempting to buy ${amountSOL} SOL worth of ${tokenData.baseSymbol || tokenMint}...`);
    
    // PRIORITY #1: Try Bags API first
    const bagsResult = await tryBagsSwap({
      inputMint: 'So11111111111111111111111111111111111111112',
      outputMint: tokenMint,
      inAmountRaw: String(Math.floor(amountSOL * 1e9)),
      slippageBps: 500,
      tag: 'BUY',
    });
    if (bagsResult?.signature) {
      // Wait for confirmation and get token balance
      await new Promise((r) => setTimeout(r, 2500));
      const tokenAccs = await rpcLimiter.run(() =>
        solanaConnection.getParsedTokenAccountsByOwner(tradingWallet!.publicKey, { mint: new PublicKey(tokenMint) })
      );
      const ui = tokenAccs.value.length ? (tokenAccs.value[0].account.data.parsed.info.tokenAmount.uiAmount || 0) : 0;
      if (ui > 0) {
        const entryPrice = amountSOL / ui;
        activePositions.set(tokenMint, {
          tokenMint,
          amountSOL,
          entryPrice,
          entryPriceSol: entryPrice,
          poolAddress: detectedPoolAddress || null,
          preferredAmmKey: detectedPoolAddress || undefined,
          preferredDex: source || undefined,
          market: mapSourceToVendorMarket(source, detectedPoolAddress) || undefined,
          peakMultiple: 1,
          soldAtMultiples: {},
        } as any);
        saveActivePositions();
        if (detectedPoolAddress) {
          tokenPoolMap.set(tokenMint, detectedPoolAddress);
          savePoolsData();
        }
        console.log(`✅ Bags BUY success: balance=${ui} entry=${entryPrice}`);
        
        // Send notification to dashboard
        if (Config.DASHBOARD_CHANNEL_ID) {
          const msg =
            `✅ <b>BUY Executed (Bags API)</b>\n\n` +
            `Token: ${tokenData.baseName || ""} (${tokenData.baseSymbol || ""})\n` +
            `Mint: <code>${tokenMint}</code>\n` +
            `Amount: ${amountSOL.toFixed(4)} SOL\n` +
            `Entry Price: ${entryPrice.toFixed(9)} SOL/token\n` +
            `Balance: ${ui.toFixed(2)} tokens\n` +
            (detectedPoolAddress ? `\n🏊 <b>Pool Address</b>: <code>${detectedPoolAddress}</code>\n<a href="https://solscan.io/account/${detectedPoolAddress}">View Pool on Solscan</a>\n` : '') +
            `\n📊 <b>Transaction</b>: <code>${bagsResult.signature}</code>\n` +
            `<a href="https://solscan.io/tx/${bagsResult.signature}">View Transaction on Solscan</a>`;
          await bot.telegram.sendMessage(Config.DASHBOARD_CHANNEL_ID, msg, { parse_mode: "HTML" }).catch(() => {});
        }
        
        lastTradeTime = Date.now();
        if ((process.env.TEST_TRADE_ONCE || "0") === "1") testTradeDone = true;
        return true;
      }
    }
    
    // PRIORITY #2: Try vendor-solana-trade BUY if we have poolAddress and source maps to a vendor market
    const vendorMarket = mapSourceToVendorMarket(source, detectedPoolAddress);
    if (vendorMarket && detectedPoolAddress) {
      try {
        console.log(`🧩 Attempting vendor-solana-trade BUY via ${vendorMarket} pool=${detectedPoolAddress}...`);
        const vendor = await import("./dex_swap/vendor_solana_trade.js");
        const solBefore = await rpcLimiter.run(() =>
          solanaConnection.getBalance(tradingWallet!.publicKey)
        );
        
        const result = await vendor.vendorBuildAndSend({
          connection: solanaConnection,
          wallet: tradingWallet,
          market: vendorMarket as any,
          direction: "buy",
          mint: tokenMint,
          amount: amountSOL,
          slippageBps: 500, // 5%
          poolId: detectedPoolAddress,
          priorityFeeSol: 0.0001,
        });
        
        // Wait for confirmation
        await new Promise((r) => setTimeout(r, 2000));
        const solAfter = await rpcLimiter.run(() =>
          solanaConnection.getBalance(tradingWallet!.publicKey)
        );
        const spentSol = (solBefore - solAfter) / 1e9;
        
        // Check transaction status
        let confirmed = false;
        for (let i = 0; i < 12; i++) {
          const status = await rpcLimiter.run(() =>
            solanaConnection.getSignatureStatus(result.txIds[0])
          );
          if (status.value) {
            if (status.value.err) {
              console.warn(`❌ Vendor BUY tx failed: ${JSON.stringify(status.value.err)}`);
              break;
            }
            if (status.value.confirmationStatus === 'confirmed' || status.value.confirmationStatus === 'finalized') {
              confirmed = true;
              break;
            }
          }
          await new Promise((r) => setTimeout(r, 5000));
        }
        
        if (confirmed) {
          console.log(`✅ Vendor BUY executed successfully: ${result.txIds[0]} (spent≈${spentSol.toFixed(6)} SOL)`);
          
          // Get token balance to calculate entry price
          const tokenAccounts = await rpcLimiter.run(() =>
            solanaConnection.getParsedTokenAccountsByOwner(tradingWallet!.publicKey, { mint: new PublicKey(tokenMint) })
          );
          const tokenBalance = tokenAccounts.value.length > 0 
            ? tokenAccounts.value[0].account.data.parsed.info.tokenAmount.uiAmount || 0
            : 0;
          
          if (tokenBalance > 0) {
            const entryPrice = amountSOL / tokenBalance;
            
            // Store position with vendor market name
            activePositions.set(tokenMint, {
              tokenMint,
              amountSOL,
              entryPrice,
              entryPriceSol: entryPrice,
              poolAddress: detectedPoolAddress,
              market: vendorMarket, // Store vendor market name for later SELL
              peakMultiple: 1,
              soldAtMultiples: {},
            });
            saveActivePositions();
            
            // Store pool address mapping
            if (detectedPoolAddress) {
              tokenPoolMap.set(tokenMint, detectedPoolAddress);
              savePoolsData();
              console.log(`💾 Saved pool address and market for ${tokenData.baseSymbol || tokenMint}: ${detectedPoolAddress} (${vendorMarket})`);
            }
            
            lastTradeTime = Date.now();
            if ((process.env.TEST_TRADE_ONCE || "0") === "1") testTradeDone = true;
            
            // Send notification to dashboard
            if (Config.DASHBOARD_CHANNEL_ID) {
              const msg =
                `✅ <b>BUY Executed (${vendorMarket})</b>\n\n` +
                `Token: ${tokenData.baseName || ""} (${tokenData.baseSymbol || ""})\n` +
                `Mint: <code>${tokenMint}</code>\n` +
                `Amount: ${amountSOL.toFixed(4)} SOL\n` +
                `Entry Price: ${entryPrice.toFixed(9)} SOL/token\n` +
                `Balance: ${tokenBalance.toFixed(2)} tokens\n` +
                `\n🏊 <b>Pool Address</b>: <code>${detectedPoolAddress}</code>\n` +
                `<a href="https://solscan.io/account/${detectedPoolAddress}">View Pool on Solscan</a>\n` +
                `\n📊 <b>Transaction</b>: <code>${result.txIds[0]}</code>\n` +
                `<a href="https://solscan.io/tx/${result.txIds[0]}">View Transaction on Solscan</a>`;
              await bot.telegram.sendMessage(Config.DASHBOARD_CHANNEL_ID, msg, { parse_mode: "HTML" }).catch(() => {});
            }
            
            return true;
          } else {
            console.warn(`⚠️ Vendor BUY succeeded but no token balance found - falling back to Jupiter`);
          }
        } else {
          console.warn(`⚠️ Vendor BUY tx not confirmed - falling back to Jupiter`);
        }
      } catch (ve: any) {
        console.warn(`⚠️ Vendor-solana-trade BUY failed (${vendorMarket}):`, ve?.message || ve);
        console.log(`🔄 Falling back to Jupiter API...`);
      }
    }
    
    // PRIORITY #3: Get swap quote from Jupiter (with retry and timeout)
    // Try both lite-api and quote-api for better reliability
    const quoteApis = [
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${tokenMint}&amount=${Math.floor(amountSOL * 1e9)}&slippageBps=500`,
      `https://quote-api.jup.ag/v6/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${tokenMint}&amount=${Math.floor(amountSOL * 1e9)}&slippageBps=500`
    ];
    
    let quote: any = null;
    let quoteError: string | null = null;
    
    // Try each API endpoint with retries
    for (const quoteUrl of quoteApis) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          console.log(`📡 Fetching Jupiter quote from ${quoteUrl.includes('lite-api') ? 'lite-api' : 'quote-api'} (attempt ${attempt}/3)...`);
          
          const quoteResponse = await fetch(quoteUrl, {
            signal: AbortSignal.timeout(30000), // 30s timeout
            headers: {
              'Accept': 'application/json',
            }
          });
          
          if (quoteResponse.ok) {
            quote = await quoteResponse.json();
            // Handle different response formats
            if (quote.error) {
              quoteError = JSON.stringify(quote.error);
              // Check if token is not tradable
              if (quote.error.includes('not tradable') || quote.error.includes('TOKEN_NOT_TRADABLE')) {
                console.warn(`❌ Token ${tokenMint} is not tradable on Jupiter - skipping`);
                return false; // Don't retry, token won't become tradable
              }
              console.warn(`❌ Jupiter quote error: ${quoteError}`);
              quote = null;
              continue;
            }
            // lite-api returns data directly, quote-api returns quote directly
            if (quote.data) quote = quote.data;
            if (quote.outAmount) {
              console.log(`✅ Quote received: ${quote.outAmount} tokens`);
              break;
            }
          } else {
            const errorText = await quoteResponse.text().catch(() => 'Unknown error');
            console.warn(`❌ Jupiter quote failed (HTTP ${quoteResponse.status}): ${errorText}`);
            // Check if token is not tradable
            if (errorText.includes('not tradable') || errorText.includes('TOKEN_NOT_TRADABLE')) {
              console.warn(`❌ Token ${tokenMint} is not tradable on Jupiter - skipping`);
              return false; // Don't retry
            }
          }
        } catch (e: any) {
          console.warn(`❌ Jupiter quote error (attempt ${attempt}/3):`, e.message || e);
        }
        
        if (quote && quote.outAmount) break;
        if (attempt < 3) {
          const delay = Math.pow(2, attempt - 1) * 1000; // Exponential backoff: 1s, 2s, 4s
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
      
      if (quote && quote.outAmount) break;
    }
    if (!quote || !quote.outAmount) {
      console.warn(`❌ Failed to get valid quote from Jupiter after all retries${quoteError ? `: ${quoteError}` : ''}`);

      // PRIORITY #4: Try GMGN fallback
      const fb = await tryExternalSwapFallback({
        inputMint: 'So11111111111111111111111111111111111111112',
        outputMint: tokenMint,
        inAmountRaw: String(Math.floor(amountSOL * 1e9)),
        slippageBps: 500,
        tag: 'BUY',
      });

      if (fb) {
        // Best-effort: compute entryPrice from actual token balance (fallback routes won't provide quote.outAmount)
        await new Promise((r) => setTimeout(r, 2500));
        const tokenAccs = await rpcLimiter.run(() =>
          solanaConnection.getParsedTokenAccountsByOwner(tradingWallet!.publicKey, { mint: new PublicKey(tokenMint) })
        );
        const ui = tokenAccs.value.length ? (tokenAccs.value[0].account.data.parsed.info.tokenAmount.uiAmount || 0) : 0;
        if (ui > 0) {
          const entryPrice = amountSOL / ui;
          activePositions.set(tokenMint, {
            tokenMint,
            amountSOL,
            entryPrice,
            entryPriceSol: entryPrice,
            poolAddress: detectedPoolAddress || null,
            preferredAmmKey: detectedPoolAddress || undefined,
            preferredDex: source || undefined,
            market: vendorMarket || mapSourceToVendorMarket(source, detectedPoolAddress) || undefined,
            peakMultiple: 1,
            soldAtMultiples: {},
          } as any);
          saveActivePositions();
          if (detectedPoolAddress) {
            tokenPoolMap.set(tokenMint, detectedPoolAddress);
            savePoolsData();
          }
          console.log(`✅ Fallback BUY success: balance=${ui} entry=${entryPrice}`);
          if ((process.env.TEST_TRADE_ONCE || "0") === "1") testTradeDone = true;
          return true;
        }
      }

      return false;
    }

    // Try to capture the exact AMM/pool Jupiter intends to use (more reliable than "first writable account" heuristics).
    // NOTE: This does NOT force the pool on Jupiter swaps, but helps reporting and later targeted DEX swaps.
    let preferredAmmKey: string | undefined = undefined;
    let preferredDex: string | undefined = undefined;
    try {
      const routePlan = (quote as any).routePlan || (quote as any).routes?.[0]?.routePlan;
      const firstHop = Array.isArray(routePlan) ? routePlan[0] : null;
      const swapInfo = firstHop?.swapInfo || firstHop?.swap || null;
      const ammKey = swapInfo?.ammKey || swapInfo?.poolId || swapInfo?.marketKey;
      const label = swapInfo?.label || swapInfo?.amm?.label || swapInfo?.market?.label;
      if (ammKey && typeof ammKey === "string") preferredAmmKey = ammKey;
      if (label && typeof label === "string") preferredDex = label;
    } catch {
      // ignore
    }

    // Safety gate: ensure token is sellable (token -> SOL) before buying.
    // This prevents "buyable but not sellable" cases where SOL->token has a route but token->SOL doesn't.
    if (Config.PRECHECK_SELL_ROUTE) {
      try {
        const expectedOutRaw = BigInt(String(quote.outAmount));
        const bps = Math.max(1, Math.min(10_000, Number(Config.PRECHECK_SELL_BPS || 500)));
        let precheckRaw = (expectedOutRaw * BigInt(bps)) / 10_000n;
        if (precheckRaw < (Config.PRECHECK_SELL_MIN_RAW || 1n)) precheckRaw = (Config.PRECHECK_SELL_MIN_RAW || 1n);
        if (precheckRaw <= 0n) precheckRaw = 1n;

        const sellQuoteApis = [
          `https://lite-api.jup.ag/swap/v1/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=${precheckRaw.toString()}&slippageBps=500`,
          `https://quote-api.jup.ag/v6/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=${precheckRaw.toString()}&slippageBps=500`,
        ];

        let sellOk = false;
        let sellErr: string | null = null;
        for (const u of sellQuoteApis) {
          try {
            const r = await fetch(u, { signal: AbortSignal.timeout(15000), headers: { Accept: "application/json" } });
            const j = await r.json().catch(() => ({}));
            const data = (j && j.data) ? j.data : j;
            if (r.ok && data && data.outAmount) {
              sellOk = true;
              break;
            }
            sellErr = (j && j.error) ? String(j.error) : (r.ok ? "no outAmount" : `HTTP ${r.status}`);
          } catch (e: any) {
            sellErr = e?.message || String(e);
          }
        }

        if (!sellOk) {
          console.warn(`❌ Precheck SELL route failed for ${tokenMint} (precheck amount raw=${precheckRaw.toString()}): ${sellErr || "no route"}`);
          // Optional: notify dashboard so user sees why we skipped.
          if (Config.DASHBOARD_CHANNEL_ID) {
            const poolAddr = (tokenData as any).poolAddress || null;
            let msg =
              `⛔️ <b>BUY Skipped (Sell route check failed)</b>\n\n` +
              `Token: ${tokenData.baseName || ""} (${tokenData.baseSymbol || ""})\n` +
              `Mint: <code>${tokenMint}</code>\n` +
              `Reason: <code>${(sellErr || "no route").slice(0, 180)}</code>\n` +
              `Precheck: tried sell quote for ${(bps / 100).toFixed(2)}% of expected tokens\n`;
            if (poolAddr) {
              msg += `\n🏊 <b>Pool Address</b>: <code>${poolAddr}</code>\n`;
              msg += `<a href="https://solscan.io/account/${poolAddr}">View Pool on Solscan</a>\n`;
            }
            await bot.telegram.sendMessage(Config.DASHBOARD_CHANNEL_ID, msg, { parse_mode: "HTML" }).catch(() => {});
          }
          return false;
        }
      } catch (e: any) {
        // If precheck itself errors unexpectedly, be conservative and skip buy.
        console.warn(`❌ Precheck SELL route error for ${tokenMint}:`, e?.message || e);
        return false;
      }
    }
    
    // Get swap transaction from Jupiter (with retry)
    // Try both lite-api and quote-api
    const swapApis = [
      'https://lite-api.jup.ag/swap/v1/swap',
      'https://quote-api.jup.ag/v6/swap'
    ];
    
    let swapData: any = null;
    
    for (const swapUrl of swapApis) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          console.log(`📡 Fetching swap transaction from ${swapUrl.includes('lite-api') ? 'lite-api' : 'quote-api'} (attempt ${attempt}/3)...`);
          
          const swapResponse = await fetch(swapUrl, {
            method: 'POST',
            headers: { 
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            body: JSON.stringify({
              quoteResponse: quote,
              userPublicKey: tradingWallet.publicKey.toBase58(),
              wrapAndUnwrapSol: true,
              dynamicComputeUnitLimit: true,
              prioritizationFeeLamports: 'auto'
            }),
            signal: AbortSignal.timeout(30000) // 30s timeout
          });
          
          if (swapResponse.ok) {
            swapData = await swapResponse.json();
            if (swapData.error) {
              console.warn(`❌ Jupiter swap error: ${JSON.stringify(swapData.error)}`);
              swapData = null;
              continue;
            }
            if (swapData.swapTransaction) {
              console.log(`✅ Swap transaction received`);
              break;
            }
          } else {
            const errorData = await swapResponse.json().catch(() => ({ error: 'Unknown error' }));
            console.warn(`❌ Swap transaction failed (HTTP ${swapResponse.status}): ${JSON.stringify(errorData)}`);
          }
        } catch (e: any) {
          console.warn(`❌ Swap transaction error (attempt ${attempt}/3):`, e.message || e);
        }
        
        if (swapData && swapData.swapTransaction) break;
        if (attempt < 3) {
          const delay = Math.pow(2, attempt - 1) * 1000; // Exponential backoff
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
      
      if (swapData && swapData.swapTransaction) break;
    }
    
    if (!swapData || !swapData.swapTransaction) {
      console.warn("❌ Failed to get swap transaction after all retries");
      return false;
    }
    
    // Deserialize and sign transaction (use VersionedTransaction for Jupiter V6)
    const swapTransactionBuf = Buffer.from(swapData.swapTransaction, 'base64');
    let transaction: Transaction | VersionedTransaction;
    
    try {
      // Try VersionedTransaction first (Jupiter V6 standard)
      transaction = VersionedTransaction.deserialize(swapTransactionBuf);
      transaction.sign([tradingWallet]);
      console.log(`✅ Transaction deserialized and signed (VersionedTransaction)`);
    } catch (e) {
      // Fallback to regular Transaction if needed
      console.warn("⚠️ VersionedTransaction failed, trying regular Transaction...");
      transaction = Transaction.from(swapTransactionBuf);
      transaction.sign(tradingWallet);
      console.log(`✅ Transaction deserialized and signed (Transaction)`);
    }
    
    // Send transaction
    // For new tokens, simulation often fails but transaction can still succeed
    // So we skip preflight and rely on on-chain execution
    console.log(`📤 Sending transaction (skipPreflight=true for new tokens)...`);
    let signature: string;
    
    try {
      signature = await rpcLimiter.run(() =>
        solanaConnection.sendRawTransaction(
          transaction instanceof VersionedTransaction 
            ? transaction.serialize() 
            : transaction.serialize(),
          {
            skipPreflight: true, // Skip simulation for new tokens (they often fail simulation but execute fine)
            maxRetries: 5,
            preflightCommitment: 'confirmed'
          }
        )
      );
    } catch (simError: any) {
      // If send fails, try with skipPreflight=false as fallback
      console.warn(`⚠️ Transaction send failed with skipPreflight=true, trying with skipPreflight=false...`);
      signature = await rpcLimiter.run(() =>
        solanaConnection.sendRawTransaction(
          transaction instanceof VersionedTransaction 
            ? transaction.serialize() 
            : transaction.serialize(),
          {
            skipPreflight: false,
            maxRetries: 3,
            preflightCommitment: 'processed'
          }
        )
      );
    }
    
    console.log(`📤 Transaction sent: ${signature}`);
    
    // Wait for confirmation with polling (more reliable than confirmTransaction)
    console.log(`⏳ Waiting for confirmation...`);
    const maxRetries = 12; // 12 checks
    const retryDelay = 5000; // 5 seconds between checks = 60s max
    
    let confirmed = false;
    let confirmationError: any = null;
    
    for (let i = 0; i < maxRetries; i++) {
      const status = await rpcLimiter.run(() =>
        solanaConnection.getSignatureStatus(signature)
      );
      
      if (status.value) {
        if (status.value.err) {
          confirmationError = status.value.err;
          break;
        }
        if (status.value.confirmationStatus === 'confirmed' || status.value.confirmationStatus === 'finalized') {
          confirmed = true;
          break;
        }
      }
      
      await new Promise(resolve => setTimeout(resolve, retryDelay));
    }
    
    if (confirmationError) {
      const errorMsg = `Transaction failed: ${JSON.stringify(confirmationError)}`;
      console.error(`❌ ${errorMsg}`);
      // Transaction failed - estimate fee loss (~0.000005 SOL per failed tx)
      dailyPnL -= 0.000005;
      console.warn(`⚠️ Daily PnL updated: ${dailyPnL.toFixed(4)} SOL (lost ~0.000005 SOL on failed tx)`);
      return false; // Return false instead of throwing to avoid breaking flow
    }
    
    if (!confirmed) {
      const timeoutMsg = `Transaction confirmation timeout after ${maxRetries * retryDelay / 1000}s`;
      console.warn(`⚠️ ${timeoutMsg} - transaction might still succeed`);
      // Don't update PnL for timeout - transaction might still succeed
      return false;
    }
    
    console.log(`✅ Buy executed successfully: ${signature}`);
    
    // Calculate entry price
    const amountTokens = parseFloat(quote.outAmount) / Math.pow(10, quote.outDecimals || 9);
    const entryPrice = amountSOL / amountTokens;
    
    // Store position with pool address (prefer detected pool; fall back to Jupiter ammKey if available)
    const poolAddress = (tokenData as any).poolAddress || preferredAmmKey || null;
    // Try to map source/preferredDex to vendor market name for better SELL routing
    const vendorMarketFromSource = mapSourceToVendorMarket((tokenData as any).source || null, poolAddress);
    const vendorMarketFromDex = preferredDex ? mapSourceToVendorMarket(preferredDex, poolAddress) : null;
    const market = vendorMarketFromSource || vendorMarketFromDex || undefined;
    
    activePositions.set(tokenMint, {
      tokenMint,
      amountSOL,
      entryPrice,
      entryPriceSol: entryPrice,
      poolAddress,
      preferredAmmKey,
      preferredDex,
      market, // Store vendor market name if available
      peakMultiple: 1,
      soldAtMultiples: {},
    });
    saveActivePositions(); // Save positions to file
    
    // Store pool address mapping for price lookup (prefer Jupiter ammKey if present)
    const poolForMap = preferredAmmKey || poolAddress;
    if (poolForMap) {
      tokenPoolMap.set(tokenMint, poolForMap);
      savePoolsData();
      console.log(`💾 Saved pool address for ${tokenData.baseSymbol || tokenMint}: ${poolForMap}`);
    }
    
    lastTradeTime = Date.now();
    if ((process.env.TEST_TRADE_ONCE || "0") === "1") testTradeDone = true;
    
    // Send notification to Dashboard
    if (Config.DASHBOARD_CHANNEL_ID) {
      const poolAge = (tokenData as any).blockTime ? Math.floor((Date.now() / 1000 - (tokenData as any).blockTime)) : 'N/A';
      const poolAddr = poolAddress || (tokenData as any).poolAddress || null;
      
      let msg = `💰 <b>Auto-Trade Executed (TEST MODE)</b>\n\n` +
        `Token: ${tokenData.baseName} (${tokenData.baseSymbol})\n` +
        `Token Address: <code>${tokenMint}</code>\n` +
        `Action: BUY\n` +
        `Amount: ${amountSOL} SOL\n` +
        `Entry Price: $${entryPrice.toFixed(8)}\n` +
        `Tokens: ${amountTokens.toLocaleString()}\n` +
        `Pool Age: ${poolAge}s\n`;
      
      // Add pool address information
      if (poolAddr) {
        msg += `\n🏊 <b>Pool Address</b>: <code>${poolAddr}</code>\n`;
        msg += `<a href="https://solscan.io/account/${poolAddr}">View Pool on Solscan</a>\n`;
      }
      
      msg += `\n<a href="https://solscan.io/tx/${signature}">View Transaction</a> | ` +
        `<a href="https://solscan.io/token/${tokenMint}">View Token</a>`;
      
      await bot.telegram.sendMessage(Config.DASHBOARD_CHANNEL_ID, msg, { parse_mode: 'HTML' }).catch((e) => {
        console.warn("Failed to send dashboard notification:", e);
      });
      console.log(`✅ Trade notification sent to Dashboard channel: ${Config.DASHBOARD_CHANNEL_ID}`);
    }
    
    return true;
  } catch (e) {
    console.warn("Trade execution error:", e);
    return false;
  }
}

// Check and execute trade
async function checkAndExecuteTrade(tokenData: TokenData) {
  if (!Config.TRADING_ENABLED) return;
  if (!Config.TRADING_BUY_ENABLED) {
    console.log(`⏸️ Buy paused (TRADING_BUY_ENABLED=0) - skipping buy for ${tokenData.baseSymbol || tokenData.baseToken}`);
    return;
  }
  
  if (!checkEntryConditions(tokenData)) return;
  
  await executeBuy(tokenData);
}

// Get token price in SOL from pool (using Jupiter quote)
async function getTokenPriceFromPool(mint: string): Promise<{ priceSol: number; priceUsd: number } | null> {
  try {
    // Get SOL price in USD first
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    
    // Use Jupiter quote API to get price from pool
    // Quote: 1 SOL -> token, then calculate price per token
    const quoteAmount = 1e9; // 1 SOL in lamports
    const quoteApis = [
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${mint}&amount=${quoteAmount}&slippageBps=500`,
      `https://quote-api.jup.ag/v6/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${mint}&amount=${quoteAmount}&slippageBps=500`
    ];
    
    for (const quoteUrl of quoteApis) {
      try {
        const quoteResponse = await fetch(quoteUrl, {
          signal: AbortSignal.timeout(10000),
          headers: { 'Accept': 'application/json' }
        });
        
        if (quoteResponse.ok) {
          const quote = await quoteResponse.json();
          if (quote.error) continue;
          
          const data = quote.data || quote;
          if (data.outAmount && data.outDecimals !== undefined) {
            // Calculate price: 1 SOL / amount of tokens received
            const tokensReceived = parseFloat(data.outAmount) / Math.pow(10, data.outDecimals || 9);
            if (tokensReceived > 0) {
              const priceSol = 1 / tokensReceived; // Price per token in SOL
              const priceUsd = priceSol * solPriceUsd; // Price per token in USD
              return { priceSol, priceUsd };
            }
          }
        }
      } catch (e) {
        // Continue to next API
      }
    }
    
    return null;
  } catch (e) {
    return null;
  }
}

// Get token price from Jupiter or Birdeye (USD price - for backward compatibility)
async function getTokenPrice(mint: string): Promise<number | null> {
  try {
    // Try Jupiter price API first
    const jupResponse = await fetch(`https://price.jup.ag/v4/price?ids=${mint}`, {
      signal: AbortSignal.timeout(5000)
    });
    if (jupResponse.ok) {
      const jupData = await jupResponse.json();
      if (jupData.data?.[mint]?.price) {
        return jupData.data[mint].price;
      }
    }
    
    // Fallback to Birdeye
    if (process.env.BIRDEYE_API_KEY) {
      const birdeyeResponse = await fetch(`https://public-api.birdeye.so/defi/price?address=${mint}`, {
        headers: { 'X-API-KEY': process.env.BIRDEYE_API_KEY },
        signal: AbortSignal.timeout(5000)
      });
      if (birdeyeResponse.ok) {
        const birdeyeData = await birdeyeResponse.json();
        if (birdeyeData.data?.value) {
          return birdeyeData.data.value;
        }
      }
    }
    
    return null;
  } catch (e) {
    return null;
  }
}

// Check token positions in wallet and calculate PnL
async function checkTokenPositions(): Promise<Array<{
  mint: string;
  symbol: string;
  balance: number;
  entryPrice: number;
  currentPrice: number;
  pnlPercent: number;
  valueSol: number;
}>> {
  if (!tradingWallet) return [];
  
  try {
    console.log(`🔍 Checking token positions in wallet ${tradingWallet.publicKey.toBase58()}...`);
    
    // Get all token accounts
    const tokenAccounts = await rpcLimiter.run(() =>
      solanaConnection.getParsedTokenAccountsByOwner(
        tradingWallet!.publicKey,
        { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
      )
    );
    
    const SOL_MINT = 'So11111111111111111111111111111111111111112';
    const positions: Array<{
      mint: string;
      symbol: string;
      balance: number;
      entryPrice: number;
      currentPrice: number;
      pnlPercent: number;
      valueSol: number;
    }> = [];
    
    // Get SOL price in USD
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      const mint = parsedInfo.mint;
      const uiAmount = parsedInfo.tokenAmount.uiAmount;
      
      // Skip if balance is 0 or very small, or if it's SOL
      if (!uiAmount || uiAmount < 0.000001 || mint === SOL_MINT) continue;
      
      // Get position from activePositions
      const position = activePositions.get(mint);
      if (!position || !position.entryPrice) continue; // Only check tokens we bought
      
      // Get token metadata
      const metadata = await fetchTokenMetadata(mint);
      const symbol = metadata?.symbol || mint.slice(0, 8) + '...';
      
      // Get current price
      const currentPrice = await getTokenPrice(mint);
      if (!currentPrice || currentPrice <= 0) continue;
      
      // Calculate PnL
      const entryPrice = position.entryPrice;
      const pnlPercent = entryPrice > 0 ? ((currentPrice - entryPrice) / entryPrice) * 100 : 0;
      const valueUsd = uiAmount * currentPrice;
      const valueSol = valueUsd / solPriceUsd;
      
      positions.push({
        mint,
        symbol,
        balance: uiAmount,
        entryPrice,
        currentPrice,
        pnlPercent,
        valueSol
      });
      
      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    return positions;
  } catch (error: any) {
    console.error("❌ Error checking token positions:", error.message);
    return [];
  }
}

// Execute sell trade (sell 50% of token balance)
async function executeSell(tokenMint: string, symbol: string, sellPercent: number = 50): Promise<boolean> {
  if (!tradingWallet) {
    console.warn("❌ Trading wallet not initialized");
    return false;
  }
  
  try {
    console.log(`💰 Attempting to sell ${sellPercent}% of ${symbol} (${tokenMint})...`);
    
    // Get token balance
    const tokenAccounts = await rpcLimiter.run(() =>
      solanaConnection.getParsedTokenAccountsByOwner(
        tradingWallet!.publicKey,
        { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
      )
    );
    
    let tokenBalance = 0;
    let tokenDecimals = 9;
    
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      if (parsedInfo.mint === tokenMint) {
        tokenBalance = parsedInfo.tokenAmount.uiAmount || 0;
        tokenDecimals = parsedInfo.tokenAmount.decimals || 9;
        break;
      }
    }
    
    if (tokenBalance <= 0) {
      console.warn(`❌ No balance found for token ${symbol}`);
      return false;
    }

    // PRIORITY #1: Try Bags API first
    const bagsAmountRaw = Math.floor((tokenBalance * sellPercent / 100) * Math.pow(10, tokenDecimals));
    if (bagsAmountRaw > 0) {
      const solBefore = await rpcLimiter.run(() =>
        solanaConnection.getBalance(tradingWallet!.publicKey)
      );
      const bagsResult = await tryBagsSwap({
        inputMint: tokenMint,
        outputMint: 'So11111111111111111111111111111111111111112',
        inAmountRaw: String(bagsAmountRaw),
        slippageBps: 500,
        tag: 'SELL',
      });
      if (bagsResult?.signature) {
        // Wait for confirmation
        await new Promise((r) => setTimeout(r, 2000));
        const solAfter = await rpcLimiter.run(() =>
          solanaConnection.getBalance(tradingWallet!.publicKey)
        );
        const receivedSol = (solAfter - solBefore) / 1e9;
        
        // Update position
        const position = activePositions.get(tokenMint);
        if (position) {
          position.amountSOL = position.amountSOL * (1 - sellPercent / 100);
          if (position.amountSOL <= 0.000001) activePositions.delete(tokenMint);
          saveActivePositions();
        }
        
        console.log(`✅ Bags SELL success: received≈${receivedSol.toFixed(6)} SOL`);
        
        // Send notification to dashboard
        if (Config.DASHBOARD_CHANNEL_ID) {
          const msg =
            `✅ <b>SELL Executed (Bags API)</b>\n\n` +
            `Token: ${symbol}\n` +
            `Mint: <code>${tokenMint}</code>\n` +
            `Sold: ${sellPercent}% of position\n` +
            `Received: ≈${receivedSol.toFixed(6)} SOL\n` +
            `\n📊 <b>Transaction</b>: <code>${bagsResult.signature}</code>\n` +
            `<a href="https://solscan.io/tx/${bagsResult.signature}">View Transaction on Solscan</a>`;
          await bot.telegram.sendMessage(Config.DASHBOARD_CHANNEL_ID, msg, { parse_mode: "HTML" }).catch(() => {});
        }
        
        return true;
      }
    }

    // PRIORITY #2: Prefer direct swap via the exact pool we bought from (if available), fallback to Jupiter.
    const pos = activePositions.get(tokenMint);
    const preferredPoolId =
      pos?.preferredAmmKey || pos?.poolAddress || tokenPoolMap.get(tokenMint) || null;
    if (preferredPoolId) {
      // Prioritize vendor market name from activePositions (set during BUY), fallback to parsing preferredDex
      let dex: any = "unknown";
      let vendorMarket: string | null = null;
      
      if (pos?.market) {
        // Use stored vendor market name directly
        vendorMarket = pos.market;
        // Map vendor market to our internal dex label for direct SDK path
        const m = pos.market.toLowerCase();
        if (m.includes("raydium") && m.includes("clmm")) dex = "raydium_clmm";
        else if (m.includes("raydium") && m.includes("cpmm")) dex = "raydium_cpmm";
        else if (m.includes("raydium")) dex = "raydium_amm";
        else if (m.includes("orca") || m.includes("whirlpool")) dex = "orca";
        else if (m.includes("meteora") && m.includes("dlmm")) dex = "meteora_dlmm";
        else if (m.includes("meteora") && m.includes("dbc")) dex = "meteora_dbc";
        else if (m.includes("meteora") && m.includes("damm")) dex = "meteora_amm";
        else if (m.includes("pumpswap")) dex = "pumpswap";
        else if (m.includes("pump")) dex = "pumpfun";
        else if (m.includes("heaven")) dex = "heaven";
        else if (m.includes("sugar")) dex = "sugar";
        else if (m.includes("boop")) dex = "boop_fun";
        else if (m.includes("moon")) dex = "moonshot";
      } else {
        // Fallback: Map Jupiter/Routing labels to our DEX ids.
        const label = (pos?.preferredDex || "").toLowerCase();
        if (label.includes("raydium")) dex = "raydium_amm";
        else if (label.includes("whirlpool") || label.includes("orca")) dex = "orca";
        else if (label.includes("meteora") && label.includes("dlmm")) dex = "meteora_dlmm";
        else if (label.includes("meteora")) dex = "meteora_amm";
        else if (label.includes("pumpswap")) dex = "pumpswap";
        else if (label.includes("pump")) dex = "pumpfun";
        else if (label.includes("heaven")) dex = "heaven";
        else if (label.includes("sugar")) dex = "sugar";
        else if (label.includes("boop")) dex = "boop_fun";
        else if (label.includes("moon")) dex = "moonshot";
      }

      const sellFractions = [1, 0.5, 0.25, 0.1, 0.05, 0.02, 0.01];
      for (const frac of sellFractions) {
        const effectivePercent = sellPercent * frac;
        const amountToSell = tokenBalance * (effectivePercent / 100);
        const amountToSellRaw = BigInt(Math.floor(amountToSell * Math.pow(10, tokenDecimals)));
        if (amountToSellRaw <= 0n) continue;

        console.log(`🏊 Trying DIRECT sell via ${dex} pool ${preferredPoolId} (${effectivePercent.toFixed(2)}%)...`);

        try {
          const solBefore = await rpcLimiter.run(() =>
            solanaConnection.getBalance(tradingWallet!.publicKey)
          );

          const attempt = await tryDirectSwapExactIn({
            connection: solanaConnection,
            wallet: tradingWallet,
            dex,
            poolId: preferredPoolId,
            inputMint: tokenMint,
            outputMint: "So11111111111111111111111111111111111111112",
            amountInRaw: amountToSellRaw,
            slippageBps: 1500, // 15% for thin/new pools; tune later if needed
          } as any);
          if (!attempt.ok) throw new Error(attempt.error || "direct swap failed");
          const res = attempt.result!;

          // Estimate received SOL by balance delta (best-effort).
          await new Promise((r) => setTimeout(r, 1500));
          const solAfter = await rpcLimiter.run(() =>
            solanaConnection.getBalance(tradingWallet!.publicKey)
          );
          const receivedSol = (solAfter - solBefore) / 1e9;

          console.log(
            `✅ Direct sell ok (${res.poolType}) tx=${res.txIds.join(
              ", "
            )} received≈${receivedSol.toFixed(6)} SOL`
          );

          // Update position tracking similar to Jupiter path (reduce by effective % of original position).
          const position = activePositions.get(tokenMint);
          if (position) {
            position.amountSOL = position.amountSOL * (1 - effectivePercent / 100);
            if (position.amountSOL <= 0.000001) activePositions.delete(tokenMint);
            saveActivePositions();
          }

          return true;
        } catch (e: any) {
          console.warn(`⚠️ Direct sell failed at ${effectivePercent.toFixed(2)}%:`, e?.message || e);

          // If direct SDK path isn't available for this DEX, try vendor-solana-trade (instruction builder) as fallback BEFORE Jupiter.
          try {
            const v = await import("./dex_swap/vendor_solana_trade.js");
            // Use stored vendorMarket from activePositions if available, otherwise try to map from dex label
            const market = vendorMarket || v.mapDexLabelToVendorMarket(String(dex));
            if (market) {
              const tokenAmountUi = amountToSellRaw === 0n ? 0 : Number(amountToSellRaw) / Math.pow(10, tokenDecimals);
              if (tokenAmountUi > 0) {
                console.log(`🧩 Trying vendor-solana-trade SELL via ${market} pool=${preferredPoolId} amount=${tokenAmountUi}...`);
                const solBefore2 = await rpcLimiter.run(() =>
                  solanaConnection.getBalance(tradingWallet!.publicKey)
                );
                const vr = await v.vendorBuildAndSend({
                  connection: solanaConnection,
                  wallet: tradingWallet,
                  market,
                  direction: "sell",
                  mint: tokenMint,
                  amount: tokenAmountUi,
                  slippageBps: 1500,
                  poolId: preferredPoolId,
                  priorityFeeSol: 0.0001,
                });
                await new Promise((r) => setTimeout(r, 1500));
                const solAfter2 = await rpcLimiter.run(() =>
                  solanaConnection.getBalance(tradingWallet!.publicKey)
                );
                const receivedSol2 = (solAfter2 - solBefore2) / 1e9;
                console.log(`✅ Vendor sell ok tx=${vr.txIds.join(", ")} received≈${receivedSol2.toFixed(6)} SOL`);

                const position = activePositions.get(tokenMint);
                if (position) {
                  position.amountSOL = position.amountSOL * (1 - effectivePercent / 100);
                  if (position.amountSOL <= 0.000001) activePositions.delete(tokenMint);
                  saveActivePositions();
                }
                return true;
              }
            }
          } catch (ve: any) {
            console.warn("⚠️ vendor-solana-trade sell fallback failed:", ve?.message || ve);
          }
          continue; // try smaller
        }
      }
    }
    
    // PRIORITY #3: Adaptive sell sizing: some pools can't consume full amount. We'll try smaller chunks automatically.
    const sellFractions = [1, 0.5, 0.25, 0.1, 0.05, 0.02, 0.01];
    let quote: any = null;
    let amountToSellRaw = 0;
    let lastQuoteErr: string | null = null;

    for (const frac of sellFractions) {
      const effectivePercent = sellPercent * frac;
      const amountToSell = tokenBalance * (effectivePercent / 100);
      amountToSellRaw = Math.floor(amountToSell * Math.pow(10, tokenDecimals));
      if (amountToSellRaw <= 0) continue;

      console.log(`📊 Token balance: ${tokenBalance.toFixed(4)}, Trying sell: ${amountToSell.toFixed(6)} tokens (${effectivePercent.toFixed(2)}%)`);

      // Get swap quote from Jupiter
      const quoteApis = [
        `https://lite-api.jup.ag/swap/v1/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=${amountToSellRaw}&slippageBps=500`,
        `https://quote-api.jup.ag/v6/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=${amountToSellRaw}&slippageBps=500`
      ];

      quote = null;
      lastQuoteErr = null;

      for (const quoteUrl of quoteApis) {
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const quoteResponse = await fetch(quoteUrl, {
              signal: AbortSignal.timeout(30000),
              headers: { 'Accept': 'application/json' }
            });

            if (quoteResponse.ok) {
              const raw = await quoteResponse.json();
              if (raw.error) {
                const errStr = String(raw.error);
                lastQuoteErr = errStr;
                if (errStr.includes('not tradable') || errStr.includes('TOKEN_NOT_TRADABLE')) {
                  console.warn(`❌ Token ${symbol} is not tradable on Jupiter`);
                  return false;
                }
                quote = null;
                continue;
              }
              quote = raw.data ? raw.data : raw;
              if (quote.outAmount) break;
            } else {
              const errorText = await quoteResponse.text().catch(() => '');
              lastQuoteErr = errorText || `HTTP ${quoteResponse.status}`;
            }
          } catch (e: any) {
            lastQuoteErr = e.message || String(e);
            console.warn(`❌ Quote error (attempt ${attempt}/3):`, lastQuoteErr);
          }

          if (quote && quote.outAmount) break;
          if (attempt < 3) {
            await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt - 1) * 1000));
          }
        }
        if (quote && quote.outAmount) break;
      }

      if (quote && quote.outAmount) {
        console.log(`✅ Sell quote OK for ${symbol} at ${(effectivePercent).toFixed(2)}% size`);
        break;
      }

      // If no route at all, trying smaller won't help much, but we continue a couple times anyway.
      console.warn(`⚠️ Sell quote failed at ${(effectivePercent).toFixed(2)}% size: ${lastQuoteErr || 'no quote'}`);
    }

    if (!quote || !quote.outAmount) {
      console.warn(`❌ Failed to get quote for selling ${symbol} after trying smaller sizes${lastQuoteErr ? `: ${lastQuoteErr}` : ''}`);
      
      // PRIORITY #4: Try GMGN fallback
      const amountToSellRawFallback = Math.floor((tokenBalance * sellPercent / 100) * Math.pow(10, tokenDecimals));
      if (amountToSellRawFallback > 0) {
        const gmgnResult = await tryExternalSwapFallback({
          inputMint: tokenMint,
          outputMint: 'So11111111111111111111111111111111111111112',
          inAmountRaw: String(amountToSellRawFallback),
          slippageBps: 500,
          tag: 'SELL',
        });
        if (gmgnResult) {
          // Wait for confirmation
          await new Promise((r) => setTimeout(r, 2000));
          const position = activePositions.get(tokenMint);
          if (position) {
            position.amountSOL = position.amountSOL * (1 - sellPercent / 100);
            if (position.amountSOL <= 0.000001) activePositions.delete(tokenMint);
            saveActivePositions();
          }
          console.log(`✅ GMGN SELL fallback success`);
          return true;
        }
      }
      
      return false;
    }
    
    // Get swap transaction
    const swapApis = [
      'https://lite-api.jup.ag/swap/v1/swap',
      'https://quote-api.jup.ag/v6/swap'
    ];
    
    let swapData: any = null;
    
    for (const swapUrl of swapApis) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const swapResponse = await fetch(swapUrl, {
            method: 'POST',
            headers: { 
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            body: JSON.stringify({
              quoteResponse: quote,
              userPublicKey: tradingWallet.publicKey.toBase58(),
              wrapAndUnwrapSol: true,
              dynamicComputeUnitLimit: true,
              prioritizationFeeLamports: 'auto'
            }),
            signal: AbortSignal.timeout(30000)
          });
          
          if (swapResponse.ok) {
            swapData = await swapResponse.json();
            if (swapData.error) {
              swapData = null;
              continue;
            }
            if (swapData.swapTransaction) break;
          }
        } catch (e: any) {
          console.warn(`❌ Swap transaction error (attempt ${attempt}/3):`, e.message);
        }
        
        if (swapData && swapData.swapTransaction) break;
        if (attempt < 3) {
          await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt - 1) * 1000));
        }
      }
      if (swapData && swapData.swapTransaction) break;
    }
    
    if (!swapData || !swapData.swapTransaction) {
      console.warn("❌ Failed to get swap transaction for sell");
      return false;
    }
    
    // Deserialize and sign transaction
    const swapTransactionBuf = Buffer.from(swapData.swapTransaction, 'base64');
    let transaction: Transaction | VersionedTransaction;
    
    try {
      transaction = VersionedTransaction.deserialize(swapTransactionBuf);
      transaction.sign([tradingWallet]);
    } catch (e) {
      transaction = Transaction.from(swapTransactionBuf);
      transaction.sign(tradingWallet);
    }
    
    // Send transaction
    const signature = await rpcLimiter.run(() =>
      solanaConnection.sendRawTransaction(
        transaction instanceof VersionedTransaction 
          ? transaction.serialize() 
          : transaction.serialize(),
        {
          skipPreflight: true,
          maxRetries: 5,
          preflightCommitment: 'confirmed'
        }
      )
    );
    
    console.log(`📤 Sell transaction sent: ${signature}`);
    
    // Wait for confirmation
    const maxRetries = 10;
    const retryDelay = 2000;
    let confirmed = false;
    let confirmationError: any = null;
    
    for (let i = 0; i < maxRetries; i++) {
      try {
        const status = await rpcLimiter.run(() =>
          solanaConnection.getSignatureStatus(signature)
        );
        
        if (status?.value?.err) {
          confirmationError = status.value.err;
          break;
        }
        
        if (status?.value?.confirmationStatus === 'confirmed' || status?.value?.confirmationStatus === 'finalized') {
          confirmed = true;
          break;
        }
        
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      } catch (e: any) {
        console.warn(`⚠️ Confirmation check error (attempt ${i + 1}/${maxRetries}):`, e.message);
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      }
    }
    
    if (confirmationError) {
      console.error(`❌ Sell transaction failed: ${JSON.stringify(confirmationError)}`);
      return false;
    }
    
    if (!confirmed) {
      console.warn(`⚠️ Sell transaction confirmation timeout - transaction might still succeed`);
      return false;
    }
    
    console.log(`✅ Sell executed successfully: ${signature}`);
    
    // Calculate realized PnL
    const position = activePositions.get(tokenMint);
    if (position) {
      const amountSOLReceived = parseFloat(quote.outAmount) / 1e9;
      const realizedPnL = amountSOLReceived - (position.amountSOL * sellPercent / 100);
      dailyPnL += realizedPnL;
      console.log(`💰 Realized PnL: ${realizedPnL >= 0 ? '+' : ''}${realizedPnL.toFixed(6)} SOL`);
    }
    
    // Update position (reduce by sell percentage)
    if (position) {
      position.amountSOL = position.amountSOL * (1 - sellPercent / 100);
      // If sold 100%, remove position
      if (position.amountSOL <= 0.000001) {
        activePositions.delete(tokenMint);
      }
      saveActivePositions(); // Save positions to file
    }
    
    return true;
  } catch (error: any) {
    console.error(`❌ Error executing sell for ${symbol}:`, error.message);
    return false;
  }
}

function parseNumList(s: string | undefined, fallback: number[]): number[] {
  if (!s) return fallback;
  const arr = s
    .split(",")
    .map((x) => Number(String(x).trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  return arr.length ? arr : fallback;
}

// Get token volume from DexScreener API
async function getTokenVolumeFromDexScreener(mint: string): Promise<{ volume24h: number; volume6h: number; volume1h: number } | null> {
  try {
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    
    const data = await response.json();
    if (!data.pairs || data.pairs.length === 0) return null;
    
    // Aggregate volume across all pairs
    let volume24h = 0;
    let volume6h = 0;
    let volume1h = 0;
    
    for (const pair of data.pairs) {
      if (pair.volume?.h24) volume24h += parseFloat(pair.volume.h24) || 0;
      if (pair.volume?.h6) volume6h += parseFloat(pair.volume.h6) || 0;
      if (pair.volume?.h1) volume1h += parseFloat(pair.volume.h1) || 0;
    }
    
    return { volume24h, volume6h, volume1h };
  } catch (e: any) {
    console.warn(`⚠️ DexScreener volume fetch failed for ${mint}:`, e.message);
    return null;
  }
}

// Get token holders count (using Solana RPC getProgramAccounts)
// Note: This can be slow for tokens with many holders. Consider caching or using Helius API if available.
async function getTokenHoldersCount(mint: string): Promise<number | null> {
  try {
    const mintPubkey = new PublicKey(mint);
    const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
    
    // Token account layout: mint is at offset 0 (32 bytes)
    // memcmp needs the mint public key as bytes (32 bytes)
    const mintBytes = mintPubkey.toBytes();
    const accounts = await rpcLimiter.run(() =>
      solanaConnection.getProgramAccounts(TOKEN_PROGRAM_ID, {
        filters: [
          { dataSize: 165 }, // Token account size
          { memcmp: { offset: 0, bytes: Buffer.from(mintBytes).toString('base64') } }, // Mint filter (offset 0, 32 bytes)
        ],
        commitment: 'confirmed',
      })
    );
    
    // For tokens with many holders, this can be slow. Use parsed accounts to filter zero balances.
    // We'll sample a subset if there are too many accounts (to avoid timeout)
    const maxAccountsToCheck = 1000; // Limit to avoid timeout
    const accountsToCheck = accounts.slice(0, maxAccountsToCheck);
    
    if (accounts.length > maxAccountsToCheck) {
      console.log(`⚠️ Token ${mint} has ${accounts.length} accounts, checking first ${maxAccountsToCheck} only`);
    }
    
    // Count non-zero balance accounts
    let holdersCount = 0;
    const batchSize = 50; // Process in batches to avoid overwhelming RPC
    
    for (let i = 0; i < accountsToCheck.length; i += batchSize) {
      const batch = accountsToCheck.slice(i, i + batchSize);
      const accountInfos = await Promise.all(
        batch.map(acc => rpcLimiter.run(() => solanaConnection.getParsedAccountInfo(acc.pubkey)))
      );
      
      for (const info of accountInfos) {
        try {
          const parsed: any = info.value?.data;
          const amount = parsed?.parsed?.info?.tokenAmount?.uiAmount || 0;
          if (amount > 0) holdersCount++;
        } catch {
          // Skip if can't parse
        }
      }
      
      // Small delay between batches to avoid rate limiting
      if (i + batchSize < accountsToCheck.length) {
        await new Promise(r => setTimeout(r, 100));
      }
    }
    
    // If we sampled, estimate total (conservative: assume same ratio)
    if (accounts.length > maxAccountsToCheck && holdersCount > 0) {
      const ratio = holdersCount / accountsToCheck.length;
      holdersCount = Math.floor(accounts.length * ratio);
    }
    
    return holdersCount;
  } catch (e: any) {
    console.warn(`⚠️ Holders count fetch failed for ${mint}:`, e.message);
    return null;
  }
}

// Monitor positions and auto-sell using SOL-multiples (2x/3x/4x...) with adaptive sizing.
// Also checks for volume spike and holders drop to trigger sell-all.
async function monitorPositions() {
  if (!Config.TRADING_ENABLED || !tradingWallet) return;
  
  try {
    // Defaults: 2x sell 50%, 3x sell 25%, 4x sell 25%, 5x sell 100% remaining (handled by percent-of-position calls)
    const ladderMultiples = parseNumList(process.env.DCA_SELL_MULTIPLES, [2, 3, 4, 5]);
    const ladderPercents = parseNumList(process.env.DCA_SELL_PCTS, [50, 25, 25, 100]);
    const trailingStopPct = Number(process.env.TRAILING_STOP_PCT || 25); // sell-all if drawdown from peak >= 25%
    
    // Volume spike & holders drop thresholds (configurable via env)
    const volumeSpikeMultiplier = Number(process.env.VOLUME_SPIKE_MULTIPLIER || 3); // 3x baseline volume = spike
    const holdersDropPct = Number(process.env.HOLDERS_DROP_PCT || 20); // 20% drop = significant
    const volumeCheckInterval = Number(process.env.VOLUME_CHECK_INTERVAL_MS || 60000); // Check every 60s
    const holdersCheckInterval = Number(process.env.HOLDERS_CHECK_INTERVAL_MS || 300000); // Check every 5min

    console.log(`🔍 [Monitor] Checking positions (SOL-multiples + volume/holders) ...`);

    for (const [mint, position] of activePositions.entries()) {
      const entrySol = position.entryPriceSol || position.entryPrice;
      if (!entrySol || entrySol <= 0) continue;

      const poolPrice = await getTokenPriceFromPool(mint);
      if (!poolPrice?.priceSol) continue;

      const currentMultiple = poolPrice.priceSol / entrySol;
      position.peakMultiple = Math.max(position.peakMultiple || 1, currentMultiple);
      position.soldAtMultiples = position.soldAtMultiples || {};

      // Initialize baseline volume/holders on first check (if not set during buy)
      const now = Date.now();
      if (position.baselineVolume24h === undefined || position.baselineVolume24h === 0) {
        const volume = await getTokenVolumeFromDexScreener(mint);
        if (volume?.volume24h) {
          position.baselineVolume24h = volume.volume24h;
          position.lastVolumeCheck = now;
          saveActivePositions();
          console.log(`📊 [Monitor] Set baseline volume24h for ${mint}: $${volume.volume24h.toLocaleString()}`);
        }
      }
      
      if (position.baselineHolders === undefined || position.baselineHolders === 0) {
        const holders = await getTokenHoldersCount(mint);
        if (holders !== null) {
          position.baselineHolders = holders;
          position.lastHoldersCheck = now;
          saveActivePositions();
          console.log(`👥 [Monitor] Set baseline holders for ${mint}: ${holders}`);
        }
      }

      // Check volume spike (every volumeCheckInterval)
      const baselineVol = position.baselineVolume24h;
      if (
        !position.volumeSpikeDetected &&
        baselineVol !== undefined &&
        baselineVol > 0 &&
        (!position.lastVolumeCheck || now - position.lastVolumeCheck >= volumeCheckInterval)
      ) {
        const volume = await getTokenVolumeFromDexScreener(mint);
        if (volume?.volume24h && baselineVol > 0) {
          position.lastVolumeCheck = now;
          const volumeRatio = volume.volume24h / baselineVol;
          
          if (volumeRatio >= volumeSpikeMultiplier) {
            position.volumeSpikeDetected = true;
            console.log(
              `📈 [Monitor] VOLUME SPIKE detected for ${mint}: ${volumeRatio.toFixed(2)}x baseline (${volume.volume24h.toLocaleString()} vs ${baselineVol.toLocaleString()}) -> SELL ALL`
            );
            const soldAll = await executeSell(mint, (position as any).symbol || mint.slice(0, 4), 100);
            if (soldAll) {
              saveActivePositions();
            }
            continue; // Skip other checks if sold
          }
        }
      }

      // Check holders drop (every holdersCheckInterval)
      const baselineHld = position.baselineHolders;
      if (
        !position.holdersDropDetected &&
        baselineHld !== undefined &&
        baselineHld > 0 &&
        (!position.lastHoldersCheck || now - position.lastHoldersCheck >= holdersCheckInterval)
      ) {
        const holders = await getTokenHoldersCount(mint);
        if (holders !== null && baselineHld > 0) {
          position.lastHoldersCheck = now;
          const holdersDrop = ((baselineHld - holders) / baselineHld) * 100;
          
          if (holdersDrop >= holdersDropPct) {
            position.holdersDropDetected = true;
            console.log(
              `👥 [Monitor] HOLDERS DROP detected for ${mint}: ${holdersDrop.toFixed(1)}% drop (${holders} vs ${baselineHld}) -> SELL ALL`
            );
            const soldAll = await executeSell(mint, (position as any).symbol || mint.slice(0, 4), 100);
            if (soldAll) {
              saveActivePositions();
            }
            continue; // Skip other checks if sold
          }
        }
      }

      // Trailing-stop: if we made at least 2x at some point and now dump hard from peak, sell all.
      if (
        !position.trailingStopSoldAll &&
        (position.peakMultiple || 1) >= 2 &&
        trailingStopPct > 0 &&
        currentMultiple <= (position.peakMultiple || 1) * (1 - trailingStopPct / 100)
      ) {
        console.log(
          `🛑 [Monitor] Trailing stop triggered for ${mint}: peak=${(position.peakMultiple || 1).toFixed(2)}x now=${currentMultiple.toFixed(2)}x (>${trailingStopPct}% drawdown) -> SELL ALL`
        );
        const soldAll = await executeSell(mint, (position as any).symbol || mint.slice(0, 4), 100);
        if (soldAll) {
          position.trailingStopSoldAll = true;
          saveActivePositions();
        }
        continue;
      }

      // Ladder sells: 2x/3x/4x/5x...
      for (let i = 0; i < ladderMultiples.length; i++) {
        const m = ladderMultiples[i];
        const pct = ladderPercents[i] ?? 0;
        if (pct <= 0) continue;
        if (currentMultiple < m) continue;
        if (position.soldAtMultiples[String(m)]) continue;

        const sym = (position as any).symbol || mint.slice(0, 4);
        console.log(`🎯 [Monitor] ${sym} reached ${currentMultiple.toFixed(2)}x (>=${m}x) -> SELL ${pct}%`);
        const sold = await executeSell(mint, sym, pct);
        if (sold) {
          position.soldAtMultiples[String(m)] = true;
          saveActivePositions();
        } else {
          // If selling failed, we'll retry next monitor tick.
          console.warn(`⚠️ [Monitor] Sell attempt failed at ${m}x for ${sym}; will retry later.`);
        }
      }
    }
  } catch (error: any) {
    console.error("❌ Error monitoring positions:", error.message);
  }
}

// Generate portfolio report message (without sending)
async function generatePortfolioReportMessage(): Promise<string> {
  if (!tradingWallet) {
    throw new Error("Trading wallet not initialized");
  }
  
  try {
    console.log(`📊 Generating portfolio report for wallet ${tradingWallet.publicKey.toBase58()}...`);
    
    // Get SOL balance
    const solBalance = await rpcLimiter.run(() =>
      solanaConnection.getBalance(tradingWallet!.publicKey)
    );
    const solAmount = solBalance / 1e9;
    
    // Get SOL price in USD
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    const solValueUsd = solAmount * solPriceUsd;
    
    // Get all token accounts
    console.log("  → Fetching token accounts...");
    const tokenAccounts = await rpcLimiter.run(() =>
      solanaConnection.getParsedTokenAccountsByOwner(
        tradingWallet!.publicKey,
        { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
      )
    );
    console.log(`  → Found ${tokenAccounts.value.length} token account(s)`);
    
    const SOL_MINT = 'So11111111111111111111111111111111111111112';
    const tokens: Array<{
      mint: string;
      symbol?: string;
      name?: string;
      balance: number;
      decimals: number;
      entryPrice?: number;
      currentPrice?: number;
      valueUsd?: number;
      valueSol?: number;
      pnl?: number;
      pnlPercent?: number;
    }> = [];
    
    let totalTokenValueUsd = 0;
    let totalTokenValueSol = 0;
    let totalPnL = 0;
    
    // Process each token account
    let processedCount = 0;
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      const mint = parsedInfo.mint;
      const uiAmount = parsedInfo.tokenAmount.uiAmount;
      const decimals = parsedInfo.tokenAmount.decimals;
      
      // Skip if balance is 0 or very small, or if it's SOL
      if (!uiAmount || uiAmount < 0.000001 || mint === SOL_MINT) continue;
      
      processedCount++;
      if (processedCount % 5 === 0) {
        console.log(`  → Processing token ${processedCount}/${tokenAccounts.value.length}...`);
      }
      
      // Get token metadata
      const metadata = await fetchTokenMetadata(mint);
      
      // Get current price from pool (token/SOL)
      const poolPrice = await getTokenPriceFromPool(mint);
      let currentPrice: number | undefined = undefined;
      let priceSol: number | undefined = undefined;
      
      if (poolPrice) {
        priceSol = poolPrice.priceSol;
        currentPrice = poolPrice.priceUsd;
      } else {
        // Fallback to Jupiter/Birdeye API if pool price not available
        currentPrice = await getTokenPrice(mint) || undefined;
        if (currentPrice) {
          priceSol = currentPrice / solPriceUsd;
        }
      }
      
      // Get entry price from activePositions
      const position = activePositions.get(mint);
      const entryPrice = position?.entryPrice;
      
      // Calculate values
      let valueUsd = 0;
      let valueSol = 0;
      let pnl = 0;
      let pnlPercent = 0;
      
      if (currentPrice && priceSol) {
        valueUsd = uiAmount * currentPrice;
        valueSol = uiAmount * priceSol; // Direct calculation from pool price
        totalTokenValueUsd += valueUsd;
        totalTokenValueSol += valueSol;
        
        if (entryPrice) {
          const entryValueUsd = uiAmount * entryPrice;
          pnl = valueUsd - entryValueUsd;
          pnlPercent = entryPrice > 0 ? ((currentPrice - entryPrice) / entryPrice) * 100 : 0;
          totalPnL += pnl;
        }
      } else if (priceSol) {
        // If we have SOL price but not USD price
        valueSol = uiAmount * priceSol;
        valueUsd = valueSol * solPriceUsd;
        totalTokenValueUsd += valueUsd;
        totalTokenValueSol += valueSol;
        
        if (entryPrice) {
          const entryValueUsd = uiAmount * entryPrice;
          pnl = valueUsd - entryValueUsd;
          pnlPercent = entryPrice > 0 ? ((currentPrice || (valueUsd / uiAmount)) - entryPrice) / entryPrice * 100 : 0;
          totalPnL += pnl;
        }
      }
      
      tokens.push({
        mint,
        symbol: metadata?.symbol || mint.slice(0, 8) + '...',
        name: metadata?.name,
        balance: uiAmount,
        decimals,
        entryPrice,
        currentPrice: currentPrice || undefined,
        valueUsd,
        valueSol: valueSol || (priceSol ? uiAmount * priceSol : 0),
        pnl,
        pnlPercent
      });
      
      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    // Sort by value (descending)
    tokens.sort((a, b) => (b.valueUsd || 0) - (a.valueUsd || 0));
    
    // Build message
    const totalPortfolioValueUsd = solValueUsd + totalTokenValueUsd;
    const totalPortfolioValueSol = solAmount + totalTokenValueSol;
    
    let message = `📊 <b>Portfolio Report</b>\n\n`;
    message += `💰 <b>Wallet Value</b>\n`;
    message += `Total Portfolio: $${totalPortfolioValueUsd.toFixed(2)} (${totalPortfolioValueSol.toFixed(4)} SOL)\n`;
    message += `SOL Balance: ${solAmount.toFixed(4)} SOL ($${solValueUsd.toFixed(2)})\n`;
    message += `Token Value: $${totalTokenValueUsd.toFixed(2)} (${totalTokenValueSol.toFixed(4)} SOL)\n\n`;
    
    if (totalPnL !== 0) {
      const totalPnLPercent = totalTokenValueUsd > 0 ? (totalPnL / (totalTokenValueUsd - totalPnL)) * 100 : 0;
      message += `📈 <b>Total PnL</b>: ${totalPnL >= 0 ? '+' : ''}$${totalPnL.toFixed(2)} (${totalPnLPercent >= 0 ? '+' : ''}${totalPnLPercent.toFixed(2)}%)\n\n`;
    }
    
    if (tokens.length > 0) {
      message += `📋 <b>Token Holdings</b> (${tokens.length} tokens)\n\n`;
      
      for (const token of tokens) {
        // Get position to access pool address
        const position = activePositions.get(token.mint);
        
        message += `🔹 <b>${token.symbol}</b>`;
        if (token.name) message += ` (${token.name})`;
        message += `\n`;
        message += `   Mint: <code>${token.mint}</code>\n`;
        message += `   Balance: ${token.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })}\n`;
        
        // Always show value in SOL (from pool price)
        if (token.valueSol && token.valueSol > 0) {
          message += `   Value: ${token.valueSol.toFixed(6)} SOL ($${(token.valueUsd || 0).toFixed(2)})\n`;
        } else {
          message += `   Value: N/A (price not available from pool)\n`;
        }
        
        // Show price from pool (token/SOL)
        const poolPrice = token.valueSol && token.balance > 0 ? token.valueSol / token.balance : null;
        if (poolPrice) {
          message += `   Price: ${poolPrice.toFixed(8)} SOL/token`;
          if (token.currentPrice) {
            message += ` ($${token.currentPrice.toFixed(8)})\n`;
          } else {
            message += `\n`;
          }
        }
        
        // Show pool address if available
        const poolAddr = tokenPoolMap.get(token.mint) || position?.poolAddress || null;
        if (poolAddr) {
          message += `   🏊 Pool: <code>${poolAddr}</code>\n`;
          message += `   <a href="https://solscan.io/account/${poolAddr}">View Pool</a>\n`;
        }
        
        // Show PnL if we have entry price
        if (token.entryPrice && token.currentPrice) {
          // Calculate entry value: balance * entryPrice
          const entryValueUsd = token.balance * token.entryPrice;
          const entryValueSol = entryValueUsd / solPriceUsd;
          const currentValueSol = token.valueSol || 0;
          const pnlSol = currentValueSol - entryValueSol;
          const pnlPercent = token.pnlPercent || 0;
          
          message += `   Entry Price: $${token.entryPrice.toFixed(8)}\n`;
          message += `   PnL: ${pnlSol >= 0 ? '+' : ''}${pnlSol.toFixed(6)} SOL `;
          message += `(${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%)\n`;
        } else if (token.currentPrice || poolPrice) {
          message += `   PnL: N/A (no entry price)\n`;
        } else {
          message += `   PnL: N/A\n`;
        }
        
        message += `   <a href="https://solscan.io/token/${token.mint}">View Token</a>\n\n`;
      }
    } else {
      message += `📋 No token holdings\n\n`;
    }
    
    message += `🕐 Report Time: ${new Date().toLocaleString('en-US', { timeZone: 'UTC' })} UTC\n`;
    message += `🔗 <a href="https://solscan.io/account/${tradingWallet.publicKey.toBase58()}">View Wallet on Solscan</a>`;
    
    return message;
  } catch (error: any) {
    console.error("❌ Error generating portfolio report:", error.message);
    if (error.stack) {
      console.error("Stack trace:", error.stack);
    }
    throw error;
  }
}

// Send portfolio report to a specific channel
async function sendPortfolioReportToChannel(channelId: string) {
  if (!channelId || !tradingWallet) {
    const errorMsg = `Cannot send portfolio report: missing channel ID (${channelId}) or trading wallet`;
    console.warn(errorMsg);
    throw new Error(errorMsg);
  }
  
  try {
    console.log(`📤 Will send to channel: ${channelId}`);
    const message = await generatePortfolioReportMessage();
    
    await bot.telegram.sendMessage(channelId, message, {
      parse_mode: 'HTML',
    });
    console.log(`✅ Portfolio report sent to channel: ${channelId}`);
  } catch (sendError: any) {
    const errorMsg = sendError.message || String(sendError);
    console.error(`❌ Failed to send portfolio report to channel ${channelId}:`, errorMsg);
    
    if (errorMsg.includes('chat not found') || errorMsg.includes('Bad Request')) {
      const helpMsg = `\n⚠️ Bot chưa được thêm vào channel hoặc channel ID không đúng.\n` +
        `Vui lòng:\n` +
        `1. Thêm bot vào channel\n` +
        `2. Đảm bảo bot có quyền gửi message\n` +
        `3. Kiểm tra channel ID: ${channelId}\n` +
        `4. Bot username: @${(await bot.telegram.getMe()).username}`;
      console.error(helpMsg);
      throw new Error(`Cannot send to channel ${channelId}: ${errorMsg}${helpMsg}`);
    }
    throw sendError;
  }
}

// Generate and send portfolio report to Dashboard
async function sendPortfolioReport() {
  const dashboardChannelId = Config.DASHBOARD_CHANNEL_ID || '-1003502670290';
  
  if (!dashboardChannelId || !tradingWallet) {
    const errorMsg = `Cannot send portfolio report: missing Dashboard channel ID (${dashboardChannelId}) or trading wallet`;
    console.warn(errorMsg);
    throw new Error(errorMsg);
  }
  
  await sendPortfolioReportToChannel(dashboardChannelId);
  
  try {
    console.log(`📊 Generating portfolio report for wallet ${tradingWallet.publicKey.toBase58()}...`);
    console.log(`📤 Will send to Dashboard channel: ${dashboardChannelId}`);
    
    // Get SOL balance
    const solBalance = await rpcLimiter.run(() =>
      solanaConnection.getBalance(tradingWallet!.publicKey)
    );
    const solAmount = solBalance / 1e9;
    
    // Get SOL price in USD
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    const solValueUsd = solAmount * solPriceUsd;
    
    // Get all token accounts
    console.log("  → Fetching token accounts...");
    const tokenAccounts = await rpcLimiter.run(() =>
      solanaConnection.getParsedTokenAccountsByOwner(
        tradingWallet!.publicKey,
        { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
      )
    );
    console.log(`  → Found ${tokenAccounts.value.length} token account(s)`);
    
    const SOL_MINT = 'So11111111111111111111111111111111111111112';
    const tokens: Array<{
      mint: string;
      symbol?: string;
      name?: string;
      balance: number;
      decimals: number;
      entryPrice?: number;
      currentPrice?: number;
      valueUsd?: number;
      valueSol?: number;
      pnl?: number;
      pnlPercent?: number;
    }> = [];
    
    let totalTokenValueUsd = 0;
    let totalTokenValueSol = 0;
    let totalPnL = 0;
    
    // Process each token account
    let processedCount = 0;
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      const mint = parsedInfo.mint;
      const uiAmount = parsedInfo.tokenAmount.uiAmount;
      const decimals = parsedInfo.tokenAmount.decimals;
      
      // Skip if balance is 0 or very small, or if it's SOL
      if (!uiAmount || uiAmount < 0.000001 || mint === SOL_MINT) continue;
      
      processedCount++;
      if (processedCount % 5 === 0) {
        console.log(`  → Processing token ${processedCount}/${tokenAccounts.value.length}...`);
      }
      
      // Get token metadata
      const metadata = await fetchTokenMetadata(mint);
      
      // Get current price from pool (token/SOL)
      const poolPrice = await getTokenPriceFromPool(mint);
      let currentPrice: number | undefined = undefined;
      let priceSol: number | undefined = undefined;
      
      if (poolPrice) {
        priceSol = poolPrice.priceSol;
        currentPrice = poolPrice.priceUsd;
      } else {
        // Fallback to Jupiter/Birdeye API if pool price not available
        currentPrice = await getTokenPrice(mint) || undefined;
        if (currentPrice) {
          priceSol = currentPrice / solPriceUsd;
        }
      }
      
      // Get entry price from activePositions
      const position = activePositions.get(mint);
      const entryPrice = position?.entryPrice;
      
      // Calculate values
      let valueUsd = 0;
      let valueSol = 0;
      let pnl = 0;
      let pnlPercent = 0;
      
      if (currentPrice && priceSol) {
        valueUsd = uiAmount * currentPrice;
        valueSol = uiAmount * priceSol; // Direct calculation from pool price
        totalTokenValueUsd += valueUsd;
        totalTokenValueSol += valueSol;
        
        if (entryPrice) {
          const entryValueUsd = uiAmount * entryPrice;
          pnl = valueUsd - entryValueUsd;
          pnlPercent = entryPrice > 0 ? ((currentPrice - entryPrice) / entryPrice) * 100 : 0;
          totalPnL += pnl;
        }
      } else if (priceSol) {
        // If we have SOL price but not USD price
        valueSol = uiAmount * priceSol;
        valueUsd = valueSol * solPriceUsd;
        totalTokenValueUsd += valueUsd;
        totalTokenValueSol += valueSol;
        
        if (entryPrice) {
          const entryValueUsd = uiAmount * entryPrice;
          pnl = valueUsd - entryValueUsd;
          pnlPercent = entryPrice > 0 ? ((currentPrice || (valueUsd / uiAmount)) - entryPrice) / entryPrice * 100 : 0;
          totalPnL += pnl;
        }
      }
      
      tokens.push({
        mint,
        symbol: metadata?.symbol || mint.slice(0, 8) + '...',
        name: metadata?.name,
        balance: uiAmount,
        decimals,
        entryPrice,
        currentPrice: currentPrice || undefined,
        valueUsd,
        valueSol: valueSol || (priceSol ? uiAmount * priceSol : 0),
        pnl,
        pnlPercent
      });
      
      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    // Sort by value (descending)
    tokens.sort((a, b) => (b.valueUsd || 0) - (a.valueUsd || 0));
    
    // Build message
    const totalPortfolioValueUsd = solValueUsd + totalTokenValueUsd;
    const totalPortfolioValueSol = solAmount + totalTokenValueSol;
    
    let message = `📊 <b>Portfolio Report</b>\n\n`;
    message += `💰 <b>Wallet Value</b>\n`;
    message += `Total Portfolio: $${totalPortfolioValueUsd.toFixed(2)} (${totalPortfolioValueSol.toFixed(4)} SOL)\n`;
    message += `SOL Balance: ${solAmount.toFixed(4)} SOL ($${solValueUsd.toFixed(2)})\n`;
    message += `Token Value: $${totalTokenValueUsd.toFixed(2)} (${totalTokenValueSol.toFixed(4)} SOL)\n\n`;
    
    if (totalPnL !== 0) {
      const totalPnLPercent = totalTokenValueUsd > 0 ? (totalPnL / (totalTokenValueUsd - totalPnL)) * 100 : 0;
      message += `📈 <b>Total PnL</b>: ${totalPnL >= 0 ? '+' : ''}$${totalPnL.toFixed(2)} (${totalPnLPercent >= 0 ? '+' : ''}${totalPnLPercent.toFixed(2)}%)\n\n`;
    }
    
    if (tokens.length > 0) {
      message += `📋 <b>Token Holdings</b> (${tokens.length} tokens)\n\n`;
      
      for (const token of tokens) {
        // Get position to access pool address
        const position = activePositions.get(token.mint);
        
        message += `🔹 <b>${token.symbol}</b>`;
        if (token.name) message += ` (${token.name})`;
        message += `\n`;
        message += `   Mint: <code>${token.mint}</code>\n`;
        message += `   Balance: ${token.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })}\n`;
        
        // Always show value in SOL (from pool price)
        if (token.valueSol && token.valueSol > 0) {
          message += `   Value: ${token.valueSol.toFixed(6)} SOL ($${(token.valueUsd || 0).toFixed(2)})\n`;
        } else {
          message += `   Value: N/A (price not available from pool)\n`;
        }
        
        // Show price from pool (token/SOL)
        const poolPrice = token.valueSol && token.balance > 0 ? token.valueSol / token.balance : null;
        if (poolPrice) {
          message += `   Price: ${poolPrice.toFixed(8)} SOL/token`;
          if (token.currentPrice) {
            message += ` ($${token.currentPrice.toFixed(8)})\n`;
          } else {
            message += `\n`;
          }
        }
        
        // Show pool address if available
        const poolAddr = tokenPoolMap.get(token.mint) || position?.poolAddress || null;
        if (poolAddr) {
          message += `   🏊 Pool: <code>${poolAddr}</code>\n`;
          message += `   <a href="https://solscan.io/account/${poolAddr}">View Pool</a>\n`;
        }
        
        // Show PnL if we have entry price
        if (token.entryPrice && token.currentPrice) {
          // Calculate entry value: balance * entryPrice
          const entryValueUsd = token.balance * token.entryPrice;
          const entryValueSol = entryValueUsd / solPriceUsd;
          const currentValueSol = token.valueSol || 0;
          const pnlSol = currentValueSol - entryValueSol;
          const pnlPercent = token.pnlPercent || 0;
          
          message += `   Entry Price: $${token.entryPrice.toFixed(8)}\n`;
          message += `   PnL: ${pnlSol >= 0 ? '+' : ''}${pnlSol.toFixed(6)} SOL `;
          message += `(${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%)\n`;
        } else if (token.currentPrice || poolPrice) {
          message += `   PnL: N/A (no entry price)\n`;
        } else {
          message += `   PnL: N/A\n`;
        }
        
        message += `   <a href="https://solscan.io/token/${token.mint}">View Token</a>\n\n`;
      }
    } else {
      message += `📋 No token holdings\n\n`;
    }
    
    message += `🕐 Report Time: ${new Date().toLocaleString('en-US', { timeZone: 'UTC' })} UTC\n`;
    message += `🔗 <a href="https://solscan.io/account/${tradingWallet.publicKey.toBase58()}">View Wallet on Solscan</a>`;
    
    // Send to Dashboard channel
    try {
      await bot.telegram.sendMessage(dashboardChannelId, message, {
        parse_mode: 'HTML'
      });
      console.log(`✅ Portfolio report sent to Dashboard channel: ${dashboardChannelId}`);
    } catch (sendError: any) {
      const errorMsg = sendError.message || String(sendError);
      console.error(`❌ Failed to send portfolio report to channel ${dashboardChannelId}:`, errorMsg);
      
      if (errorMsg.includes('chat not found') || errorMsg.includes('Bad Request')) {
        const helpMsg = `\n⚠️ Bot chưa được thêm vào channel hoặc channel ID không đúng.\n` +
          `Vui lòng:\n` +
          `1. Thêm bot vào channel "New_Gems_Dashboard"\n` +
          `2. Đảm bảo bot có quyền gửi message\n` +
          `3. Kiểm tra channel ID trong all-dex.env: ${dashboardChannelId}\n` +
          `4. Bot username: @${(await bot.telegram.getMe()).username}`;
        console.error(helpMsg);
        throw new Error(`Cannot send to channel ${dashboardChannelId}: ${errorMsg}${helpMsg}`);
      }
      throw sendError;
    }
    
  } catch (error: any) {
    console.error("❌ Error generating portfolio report:", error.message);
    if (error.stack) {
      console.error("Stack trace:", error.stack);
    }
  }
}

// Load pools data on startup
loadPoolsData();
loadActivePositions();

setupBotInteractions()
  .catch((e) => console.warn("setupBotInteractions error:", e))
  .finally(() => {
    startHeartbeat();
    watchDexes();
    
    // Start gem confirmation checker
    startGemConfirmationChecker();
    if (Config.TRADING_ENABLED) {
      tradingWallet = initTradingWallet();
      if (tradingWallet) {
        console.log(`✅ Trading wallet initialized: ${tradingWallet.publicKey.toBase58()}`);
        
        // Send initial portfolio report after 5 seconds
        setTimeout(() => {
          console.log("📊 Sending initial portfolio report...");
          sendPortfolioReport().catch(e => console.warn("Failed to send initial portfolio report:", e));
        }, 5000);
        
        // Send portfolio report every hour (1 hour = 60 * 60 * 1000 ms)
        const hourlyInterval = 60 * 60 * 1000; // 1 hour in milliseconds
        console.log(`⏰ Portfolio report will be sent automatically every hour (${hourlyInterval / 1000 / 60} minutes)`);
        setInterval(() => {
          console.log("📊 [Scheduled] Sending hourly portfolio report...");
          sendPortfolioReport().catch(e => console.warn("Failed to send scheduled portfolio report:", e));
        }, hourlyInterval);
        
        // Monitor positions every 2 minutes for auto-sell (when profit >= 100% = 2x)
        const monitorInterval = 2 * 60 * 1000; // 2 minutes
        console.log(`🔍 Position monitoring enabled - checking every ${monitorInterval / 1000 / 60} minutes for 2x+ profit (>= 100%)`);
        setInterval(() => {
          monitorPositions().catch(e => console.warn("Failed to monitor positions:", e));
        }, monitorInterval);
        
        // Run initial position check after 10 seconds
        setTimeout(() => {
          monitorPositions().catch(e => console.warn("Failed to run initial position check:", e));
        }, 10000);
      }
    }
  });
