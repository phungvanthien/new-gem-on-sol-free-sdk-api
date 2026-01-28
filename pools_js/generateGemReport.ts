/**
 * Generate Gem Analysis Report
 * Compares recorded gem stats with current market data
 */

import { Connection, PublicKey, clusterApiUrl } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Config } from "./utils.js";
import { GemStatEntry, readEntries } from "./gemStatsRecorder.js";
import { evaluateTokenV2 } from "./gemScoreEngineV2.js";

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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface GemAnalysis {
  recorded: GemStatEntry;
  current?: {
    gemScore?: number;
    priceUsd?: number;
    liquidityUsd?: number;
    marketCapUsd?: number;
    ageMinutes?: number;
  };
  comparison: {
    gemScoreDelta?: number;
    priceChangePercent?: number;
    liquidityChangePercent?: number;
    marketCapChangePercent?: number;
  };
  status: "success" | "error" | "skipped";
  error?: string;
}

async function fetchCurrentData(
  connection: Connection,
  tokenMint: string,
  rpcLimiter: RpcLimiter
): Promise<GemAnalysis["current"]> {
  try {
    const mintPk = new PublicKey(tokenMint);
    
    // Get current gem score
    const gemScore = await evaluateTokenV2(
      connection,
      mintPk,
      null,
      "TOKEN",
      "Token",
      null,
      "report",
      0,
      [],
      undefined,
      rpcLimiter
    );

    // Try to get token supply and price info
    let priceUsd: number | undefined;
    let liquidityUsd: number | undefined;
    let marketCapUsd: number | undefined;

    try {
      const supplyInfo = await rpcLimiter.run(() =>
        connection.getTokenSupply(mintPk, "confirmed")
      );
      const supply = Number(supplyInfo.value.uiAmount || 0);

      // Try to get price from Birdeye or other sources
      // For now, we'll use a placeholder - you can enhance this with actual price API
      // priceUsd = await fetchPriceFromAPI(tokenMint);
    } catch (e) {
      // Price fetch failed, continue without it
    }

    return {
      gemScore: gemScore.totalScore,
      priceUsd,
      liquidityUsd,
      marketCapUsd,
      ageMinutes: gemScore.metadata.ageMinutes,
    };
  } catch (error: any) {
    throw new Error(`Failed to fetch current data: ${error.message}`);
  }
}

function formatNumber(value: number | undefined, decimals = 2): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "N/A";
  return value.toLocaleString(undefined, { maximumFractionDigits: decimals });
}

function formatPercent(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "N/A";
  const sign = value >= 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function formatDate(timestamp: number | undefined): string {
  if (!timestamp) return "N/A";
  return new Date(timestamp).toLocaleString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function generateMarkdownReport(analyses: GemAnalysis[]): string {
  const now = new Date();
  const totalGems = analyses.length;
  const successful = analyses.filter((a) => a.status === "success").length;
  const errors = analyses.filter((a) => a.status === "error").length;

  let md = `# Gem Analysis Report\n\n`;
  md += `**Generated:** ${now.toLocaleString()}\n\n`;
  md += `## Summary\n\n`;
  md += `- **Total Gems Analyzed:** ${totalGems}\n`;
  md += `- **Successfully Updated:** ${successful}\n`;
  md += `- **Errors:** ${errors}\n\n`;

  // Top performers by price change
  const priceChanges = analyses
    .filter((a) => a.comparison.priceChangePercent !== undefined)
    .sort((a, b) => (b.comparison.priceChangePercent || 0) - (a.comparison.priceChangePercent || 0))
    .slice(0, 10);

  if (priceChanges.length > 0) {
    md += `## 🚀 Top 10 Price Gainers\n\n`;
    md += `| Rank | Token | Symbol | Initial Price | Current Price | Change | Score Change |\n`;
    md += `|------|-------|--------|---------------|---------------|--------|--------------|\n`;
    priceChanges.forEach((analysis, idx) => {
      const r = analysis.recorded;
      const c = analysis.current;
      const comp = analysis.comparison;
      md += `| ${idx + 1} | \`${r.tokenMint.slice(0, 8)}...\` | ${r.symbol || "N/A"} | `;
      md += `$${formatNumber(r.priceUsd, 6)} | $${formatNumber(c?.priceUsd, 6)} | `;
      md += `${formatPercent(comp.priceChangePercent)} | `;
      md += `${comp.gemScoreDelta !== undefined ? (comp.gemScoreDelta >= 0 ? "+" : "") + comp.gemScoreDelta.toFixed(1) : "N/A"} |\n`;
    });
    md += `\n`;
  }

  // Score improvements
  const scoreImprovements = analyses
    .filter((a) => a.comparison.gemScoreDelta !== undefined && a.comparison.gemScoreDelta > 0)
    .sort((a, b) => (b.comparison.gemScoreDelta || 0) - (a.comparison.gemScoreDelta || 0))
    .slice(0, 10);

  if (scoreImprovements.length > 0) {
    md += `## 📈 Top 10 Score Improvements\n\n`;
    md += `| Rank | Token | Symbol | Initial Score | Current Score | Delta |\n`;
    md += `|------|-------|--------|---------------|---------------|-------|\n`;
    scoreImprovements.forEach((analysis, idx) => {
      const r = analysis.recorded;
      const c = analysis.current;
      const comp = analysis.comparison;
      md += `| ${idx + 1} | \`${r.tokenMint.slice(0, 8)}...\` | ${r.symbol || "N/A"} | `;
      md += `${r.gemScore || "N/A"}/100 | ${c?.gemScore || "N/A"}/100 | `;
      md += `+${comp.gemScoreDelta?.toFixed(1) || "N/A"} |\n`;
    });
    md += `\n`;
  }

  // Detailed table
  md += `## 📊 Detailed Analysis\n\n`;
  md += `| Token | Symbol | Initial Score | Current Score | Score Δ | Initial Price | Current Price | Price Δ | Recorded At |\n`;
  md += `|-------|--------|---------------|---------------|---------|---------------|---------------|---------|-------------|\n`;

  analyses.forEach((analysis) => {
    const r = analysis.recorded;
    const c = analysis.current;
    const comp = analysis.comparison;
    const tokenShort = r.tokenMint.slice(0, 8) + "...";
    md += `| \`${tokenShort}\` | ${r.symbol || "N/A"} | `;
    md += `${r.gemScore || "N/A"}/100 | ${c?.gemScore || "N/A"}/100 | `;
    md += `${comp.gemScoreDelta !== undefined ? (comp.gemScoreDelta >= 0 ? "+" : "") + comp.gemScoreDelta.toFixed(1) : "N/A"} | `;
    md += `$${formatNumber(r.priceUsd, 6)} | $${formatNumber(c?.priceUsd, 6)} | `;
    md += `${formatPercent(comp.priceChangePercent)} | `;
    md += `${formatDate(r.recordedAt)} |\n`;
  });

  md += `\n## 🔗 Links\n\n`;
  analyses.forEach((analysis) => {
    const r = analysis.recorded;
    md += `- **${r.symbol || r.tokenMint.slice(0, 8)}**: `;
    md += `[Birdeye](https://birdeye.so/token/${r.tokenMint}?chain=solana) | `;
    md += `[Dexscreener](https://dexscreener.com/solana/${r.tokenMint}) | `;
    md += `[Solscan](https://solscan.io/token/${r.tokenMint})\n`;
  });

  return md;
}

async function generateReport() {
  console.log("📊 Starting Gem Analysis Report Generation...\n");

  // Load recorded stats
  const entries = readEntries();
  if (entries.length === 0) {
    console.log("❌ No gem stats found. Run the bot first to collect data.");
    return;
  }

  console.log(`📂 Found ${entries.length} recorded gems\n`);

  // Setup connection
  const connection = new Connection(Config.RPC_CONNECTION || clusterApiUrl("mainnet-beta"));
  const rpcLimiter = new RpcLimiter(parseInt(Config.RPC_RPS || "2", 10) || 2);

  const analyses: GemAnalysis[] = [];

  // Process each gem
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    console.log(`[${i + 1}/${entries.length}] Analyzing ${entry.symbol || entry.tokenMint.slice(0, 8)}...`);

    try {
      const current = await fetchCurrentData(connection, entry.tokenMint, rpcLimiter);
      
      const comparison: GemAnalysis["comparison"] = {};
      
      if (typeof current.gemScore === "number" && typeof entry.gemScore === "number") {
        comparison.gemScoreDelta = current.gemScore - entry.gemScore;
      }
      
      if (typeof current.priceUsd === "number" && typeof entry.priceUsd === "number" && entry.priceUsd > 0) {
        comparison.priceChangePercent = ((current.priceUsd - entry.priceUsd) / entry.priceUsd) * 100;
      }
      
      if (typeof current.liquidityUsd === "number" && typeof entry.liquidityUsd === "number" && entry.liquidityUsd > 0) {
        comparison.liquidityChangePercent = ((current.liquidityUsd - entry.liquidityUsd) / entry.liquidityUsd) * 100;
      }

      analyses.push({
        recorded: entry,
        current,
        comparison,
        status: "success",
      });

      // Rate limiting delay
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (error: any) {
      console.warn(`  ⚠️ Error: ${error.message}`);
      analyses.push({
        recorded: entry,
        comparison: {},
        status: "error",
        error: error.message,
      });
    }
  }

  // Generate markdown report
  const mdReport = generateMarkdownReport(analyses);
  const reportsDir = path.join(__dirname, "..", "reports");
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  const mdPath = path.join(reportsDir, `gem-analysis-${Date.now()}.md`);
  fs.writeFileSync(mdPath, mdReport, "utf-8");
  console.log(`\n✅ Markdown report saved: ${mdPath}`);

  // Note: PDF generation would require additional library (like pdfkit or puppeteer)
  // For now, users can convert MD to PDF using external tools
  console.log(`\n💡 To convert to PDF, use: pandoc ${mdPath} -o ${mdPath.replace('.md', '.pdf')}`);
  console.log(`   Or use an online MD to PDF converter.\n`);
}

// Run if executed directly
generateReport().catch((error) => {
  console.error("❌ Report generation failed:", error);
  process.exit(1);
});

export { generateReport };
