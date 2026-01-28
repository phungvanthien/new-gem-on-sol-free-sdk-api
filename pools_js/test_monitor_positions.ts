import { Connection, PublicKey, clusterApiUrl } from "@solana/web3.js";
import * as dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
const envFile = process.env.ENV_FILE || "all-dex.env";
const envPath = path.join(__dirname, envFile);
dotenv.config({ path: envPath });

const RPC_CONNECTION = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
const connection = new Connection(RPC_CONNECTION, "confirmed");

// Read active positions
const activePositionsPath = path.join(__dirname, "active_positions.json");
const activePositions = JSON.parse(fs.readFileSync(activePositionsPath, "utf-8"));

console.log(`📊 Found ${Object.keys(activePositions).length} active positions\n`);

// Get token price from pool (simplified - using Jupiter quote)
async function getTokenPriceFromPool(tokenMint: string): Promise<{ priceSol: number } | null> {
  try {
    const quoteUrl = `https://quote-api.jup.ag/v6/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=1000000&slippageBps=500`;
    const response = await fetch(quoteUrl, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const quote = await response.json();
    const priceSol = parseFloat(quote.outAmount) / 1e9 / (parseFloat(quote.inAmount) / 1e6);
    return { priceSol };
  } catch (e) {
    return null;
  }
}

// Main check
async function checkPositions() {
  console.log("🔍 Checking positions for sell opportunities...\n");
  
  const DCA_SELL_PCTS = (process.env.DCA_SELL_PCTS || "50,25,25,100").split(",").map(Number);
  const DCA_SELL_MULTIPLES = (process.env.DCA_SELL_MULTIPLES || "2,3,4,5").split(",").map(Number);
  const TRAILING_STOP_PCT = Number(process.env.TRAILING_STOP_PCT || 25);
  
  for (const [mint, position] of Object.entries(activePositions) as any[]) {
    const entrySol = position.entryPriceSol || position.entryPrice;
    if (!entrySol || entrySol <= 0) continue;
    
    console.log(`\n${"=".repeat(60)}`);
    console.log(`Token: ${mint.slice(0, 8)}...${mint.slice(-8)}`);
    console.log(`Entry Price: ${entrySol.toFixed(9)} SOL/token`);
    
    const poolPrice = await getTokenPriceFromPool(mint);
    if (!poolPrice?.priceSol) {
      console.log(`⚠️  Could not fetch current price`);
      continue;
    }
    
    const currentMultiple = poolPrice.priceSol / entrySol;
    const peakMultiple = Math.max(position.peakMultiple || 1, currentMultiple);
    
    console.log(`Current Price: ${poolPrice.priceSol.toFixed(9)} SOL/token`);
    console.log(`Current Multiple: ${currentMultiple.toFixed(2)}x`);
    console.log(`Peak Multiple: ${peakMultiple.toFixed(2)}x`);
    
    // Check trailing stop
    if (peakMultiple >= 2 && currentMultiple <= peakMultiple * (1 - TRAILING_STOP_PCT / 100)) {
      console.log(`🛑 TRAILING STOP: Peak ${peakMultiple.toFixed(2)}x, now ${currentMultiple.toFixed(2)}x (${((1 - currentMultiple/peakMultiple) * 100).toFixed(1)}% drawdown) -> SELL ALL`);
    }
    
    // Check ladder sells
    for (let i = 0; i < DCA_SELL_MULTIPLES.length; i++) {
      const m = DCA_SELL_MULTIPLES[i];
      const pct = DCA_SELL_PCTS[i] ?? 0;
      if (currentMultiple >= m && !position.soldAtMultiples?.[String(m)]) {
        console.log(`🎯 REACHED ${m}x -> Should SELL ${pct}% (not sold yet)`);
      } else if (position.soldAtMultiples?.[String(m)]) {
        console.log(`✅ Already sold ${pct}% at ${m}x`);
      }
    }
  }
  
  console.log(`\n${"=".repeat(60)}\n`);
  console.log("✅ Check complete! Bot will automatically execute sells when conditions are met.");
}

checkPositions().then(() => process.exit(0)).catch((e) => {
  console.error(e);
  process.exit(1);
});
