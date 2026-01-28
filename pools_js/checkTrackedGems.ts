/**
 * Manual script to check all tracked gems for confirmation
 * Run this to manually trigger confirmation checks for all tracked gems
 */

import { Connection, PublicKey, clusterApiUrl } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Config } from "./utils.js";
import {
  readEntries,
  checkConfirmationConditions,
  removeFromTracker,
} from "./gemConfirmationTracker.js";
import { formatGemConfirmationAlert } from "./gemConfirmationFormatter.js";
import { evaluateTokenV2 } from "./gemScoreEngineV2.js";
import { Telegraf } from "telegraf";
import type { MarketData } from "./telegramAlertFormatterV2.js";
import { fetchTokenPriceData, PriceSource } from "./priceService.js";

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

interface TrackedGemResult {
  tokenMint: string;
  symbol?: string;
  ageMinutes: number;
  status: "confirmed" | "failed" | "error";
  reasons: string[];
  scoreDelta?: number;
  priceBefore?: number;
  priceAfter?: number;
  priceChangePercent?: number;
  priceSource: PriceSource;
}

function getReportsDir() {
  const reportsDir = path.join(fileURLToPath(new URL(".", import.meta.url)), "..", "reports");
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }
  return reportsDir;
}

function writeSummary(results: TrackedGemResult[], stats: { checked: number; confirmed: number; failed: number }) {
  const now = new Date();
  const lines: string[] = [];
  lines.push("# Tracked Gems Check Summary");
  lines.push(`Date: ${now.toLocaleString()}`);
  lines.push("");
  lines.push("## Overview");
  lines.push(`- Total checked: ${stats.checked}`);
  lines.push(`- Confirmed: ${stats.confirmed}`);
  lines.push(`- Failed/Error: ${stats.failed}`);
  lines.push("");
  lines.push("## Details");
  lines.push("| Token | Status | Score Δ | Price Δ | Price Source | Reasons |");
  lines.push("|---|---|---|---|---|---|");
  for (const res of results) {
    const tokenCap = res.symbol || res.tokenMint.slice(0, 8);
    const scoreDelta = res.scoreDelta !== undefined ? `${res.scoreDelta >= 0 ? "+" : ""}${res.scoreDelta.toFixed(1)}` : "N/A";
    const priceBefore = res.priceBefore ? `$${res.priceBefore.toFixed(6)}` : "N/A";
    const priceAfter = res.priceAfter ? `$${res.priceAfter.toFixed(6)}` : "N/A";
    const priceDelta = res.priceChangePercent !== undefined ? `${res.priceChangePercent >= 0 ? "+" : ""}${res.priceChangePercent.toFixed(2)}%` : "N/A";
    const reasons = res.reasons.length ? res.reasons.join("<br>") : "-";
    lines.push(`| \`${tokenCap}\` | ${res.status} | ${scoreDelta} | ${priceBefore} → ${priceAfter} (${priceDelta}) | ${res.priceSource} | ${reasons} |`);
  }

  const summaryPath = path.join(getReportsDir(), `check-gems-summary-${now.getTime()}.md`);
  fs.writeFileSync(summaryPath, lines.join("\n") + "\n", "utf-8");
  console.log(`\n📄 Summary saved: ${summaryPath}`);
}

async function checkTrackedGemsForChannel(channelId: string) {
  console.log("🔍 Starting manual check of all tracked gems...\n");

  if (!Config.BOT_TOKEN) {
    console.error("❌ BOT_TOKEN not configured");
    return;
  }

  if (!Config.SMART_MONEY_CHANNEL_ID) {
    console.error("❌ Smart Money channel ID not configured");
    return;
  }

  const bot = new Telegraf(Config.BOT_TOKEN);
  const connection = new Connection(
    Config.RPC_CONNECTION || clusterApiUrl("mainnet-beta")
  );
  const rpcLimiter = new RpcLimiter(parseInt(Config.RPC_RPS || "2", 10) || 2);

  const allEntries = readEntries();
  const trackedGems = allEntries.filter((e) => e.channelId === channelId);

  if (trackedGems.length === 0) {
    console.log(`❌ No tracked gems found for channel ${channelId}`);
    return;
  }

  if (trackedGems.length === 0) {
    console.log("❌ No tracked gems found");
    return;
  }

  console.log(`📊 Found ${trackedGems.length} tracked gem(s)\n`);

  let checked = 0;
  let confirmed = 0;
  let failed = 0;
  let errors = 0;
  const results: TrackedGemResult[] = [];

  for (const initial of trackedGems) {
    try {
      checked++;
      const ageMin = Math.floor((Date.now() - initial.recordedAt) / 60000);
      console.log(
        `[${checked}/${trackedGems.length}] Checking ${initial.symbol || initial.tokenMint.slice(0, 8)}... (${ageMin}m old)`
      );

      const tokenMint = new PublicKey(initial.tokenMint);

      // Re-evaluate gem score
      const currentGemScore = await evaluateTokenV2(
        connection,
        tokenMint,
        null,
        initial.symbol || initial.tokenMint,
        initial.tokenName || initial.symbol || initial.tokenMint,
        null,
        initial.source || "manual_check",
        0,
        [],
        undefined,
        rpcLimiter
      );

      // Try to fetch current price with Birdeye as the top priority, then DexScreener/FDV
      const priceData = await fetchTokenPriceData(initial.tokenMint, {
        supply: initial.supply,
        marketCapUsd: initial.marketCapUsd,
      });
      let currentPriceUsd = priceData.priceUsd;
      let priceSol = priceData.priceSol;
      let priceSource: PriceSource = priceData.priceSource;

      if (currentPriceUsd === undefined && initial.priceUsd !== undefined) {
        currentPriceUsd = initial.priceUsd;
        priceSource = "Fallback";
        if (priceData.solPriceUsd && priceData.solPriceUsd > 0) {
          priceSol = initial.priceUsd / priceData.solPriceUsd;
        }
        console.log(
          `  ⚠️ WARNING: Using initial price as fallback (price may not be updated): $${currentPriceUsd.toFixed(
            6
          )}`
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

      console.log(
        `  📊 Score: ${initial.gemScore} → ${currentGemScore.totalScore} (Δ${checkResult.scoreDelta?.toFixed(1) || "N/A"})`
      );
      console.log(
        `  💰 Price: $${initial.priceUsd?.toFixed(6) || "N/A"} → $${currentPriceUsd?.toFixed(6) || "N/A"}${
          priceSol ? ` (${priceSol.toFixed(6)} SOL)` : ""
        } (source: ${priceSource})`
      );
      console.log(
        `  ✅ All categories improved: ${checkResult.allCategoriesImproved}`
      );

      if (checkResult.confirmed) {
        confirmed++;
        console.log(`  ✅ CONFIRMED - Sending alert...`);

        const marketData: MarketData = {
          tokenName: initial.tokenName,
          tokenSymbol: initial.symbol,
          priceUsd: currentPriceUsd,
          priceSol,
          marketCapUsd: undefined,
          liquidityUsd: undefined,
          solPriceUsd: priceData.solPriceUsd,
          links: {
            birdeye: `https://birdeye.so/token/${initial.tokenMint}?chain=solana`,
            dexscreener: `https://dexscreener.com/solana/${initial.tokenMint}`,
            solscan: `https://solscan.io/token/${initial.tokenMint}`,
            rugcheck: `https://rugcheck.xyz/tokens/${initial.tokenMint}`,
          },
        };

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

        console.log(`  📤 Alert sent to Smart Money channel\n`);

        // Remove from tracker
        removeFromTracker(initial.tokenMint);
      } else {
        failed++;
        console.log(`  ❌ Not confirmed: ${checkResult.reasons.join(", ")}\n`);
        // Still remove to avoid re-checking
        removeFromTracker(initial.tokenMint);
      }

      // record result
      const priceChangePercent =
        currentPriceUsd !== undefined && initial.priceUsd
          ? ((currentPriceUsd - initial.priceUsd) / initial.priceUsd) * 100
          : undefined;
      results.push({
        tokenMint: initial.tokenMint,
        symbol: initial.symbol,
        ageMinutes: ageMin,
        status: checkResult.confirmed ? "confirmed" : "failed",
        reasons: checkResult.reasons,
        scoreDelta: checkResult.scoreDelta,
        priceBefore: initial.priceUsd,
        priceAfter: currentPriceUsd,
        priceChangePercent,
        priceSource,
      });

      // Rate limiting delay
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } catch (error: any) {
      errors++;
      console.error(`  ⚠️ Error: ${error.message}\n`);
      results.push({
        tokenMint: initial.tokenMint,
        symbol: initial.symbol,
        ageMinutes: Math.floor((Date.now() - initial.recordedAt) / 60000),
        status: "error",
        reasons: [error.message || "Unknown error"],
        priceSource: "Fallback",
      });
      removeFromTracker(initial.tokenMint);
    }
  }

  console.log(`\n✅ Check completed:`);
  console.log(`   Total checked: ${checked}`);
  console.log(`   Confirmed: ${confirmed}`);
  console.log(`   Failed: ${failed}`);
  if (errors > 0) {
    console.log(`   Errors: ${errors}`);
  }
  writeSummary(results, { checked, confirmed, failed: failed + errors });
}

// Run if executed directly
  const channelParam = process.argv[2] || Config.CHANNEL_ID || "-1003579040339";
  checkTrackedGemsForChannel(channelParam).catch((error) => {
  console.error("❌ Error:", error);
  process.exit(1);
});
