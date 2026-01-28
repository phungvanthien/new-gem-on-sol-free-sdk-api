import { Connection, PublicKey, Keypair, clusterApiUrl } from "@solana/web3.js";
import * as dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import bs58 from "bs58";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
const envFile = process.env.ENV_FILE || "all-dex.env";
const envPath = path.join(__dirname, envFile);
dotenv.config({ path: envPath });

const RPC_CONNECTION = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
const connection = new Connection(RPC_CONNECTION, "confirmed");

// Initialize trading wallet
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY;
if (!TRADING_PRIVATE_KEY) {
  console.error("❌ TRADING_PRIVATE_KEY not found");
  process.exit(1);
}

const secretKey = bs58.decode(TRADING_PRIVATE_KEY);
const tradingWallet = Keypair.fromSecretKey(secretKey);
const walletAddress = tradingWallet.publicKey.toBase58();

console.log(`🔍 Checking which tokens can be sold via Bags API\n`);
console.log(`Wallet: ${walletAddress}\n`);

// Read active positions
const activePositionsPath = path.join(__dirname, "active_positions.json");
let activePositions: any = {};
if (fs.existsSync(activePositionsPath)) {
  activePositions = JSON.parse(fs.readFileSync(activePositionsPath, "utf-8"));
}

const baseUrl = process.env.BAGS_BASE_URL || 'https://public-api-v2.bags.fm';
const apiKey = process.env.BAGS_API_KEY;

if (!apiKey) {
  console.error("❌ BAGS_API_KEY not found");
  process.exit(1);
}

async function checkTokenSellable(tokenMint: string, tokenBalance: number, tokenDecimals: number): Promise<{
  sellable: boolean;
  error?: string;
  priceImpact?: string;
  expectedSol?: number;
}> {
  try {
    // Use a small test amount (1% of balance or minimum 1000 raw units)
    const testAmountRaw = Math.max(
      Math.floor((tokenBalance * 0.01) * Math.pow(10, tokenDecimals)),
      1000 // Minimum 1000 raw units for testing
    );
    
    const quoteUrl = new URL('/api/v1/trade/quote', baseUrl);
    quoteUrl.searchParams.set('inputMint', tokenMint);
    quoteUrl.searchParams.set('outputMint', 'So11111111111111111111111111111111111111112');
    quoteUrl.searchParams.set('amount', String(testAmountRaw));
    quoteUrl.searchParams.set('slippageMode', 'manual');
    quoteUrl.searchParams.set('slippageBps', '500');
    
    const response = await fetch(quoteUrl.toString(), {
      method: 'GET',
      headers: {
        'accept': 'application/json',
        'x-api-key': apiKey,
      },
      signal: AbortSignal.timeout(10000), // 10 second timeout
    });
    
    if (!response.ok) {
      if (response.status === 429) {
        return { sellable: false, error: 'Rate limit exceeded' };
      }
      const txt = await response.text().catch(() => '');
      return { sellable: false, error: `HTTP ${response.status}: ${txt.slice(0, 100)}` };
    }
    
    const data = await response.json();
    
    if (!data.success) {
      return { sellable: false, error: data.error || 'API returned success=false' };
    }
    
    const quoteResponse = data.response;
    if (!quoteResponse || !quoteResponse.outAmount) {
      return { sellable: false, error: 'No quote response or outAmount' };
    }
    
    const expectedSol = parseFloat(quoteResponse.outAmount) / 1e9;
    const priceImpact = quoteResponse.priceImpactPct || 'N/A';
    
    return {
      sellable: true,
      priceImpact: String(priceImpact),
      expectedSol,
    };
    
  } catch (error: any) {
    return {
      sellable: false,
      error: error?.message || String(error),
    };
  }
}

async function main() {
  try {
    // Get all token accounts
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(
      tradingWallet.publicKey,
      { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
    );
    
    const tokens: Array<{
      mint: string;
      balance: number;
      decimals: number;
      symbol?: string;
    }> = [];
    
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      const mint = parsedInfo.mint;
      const balance = parsedInfo.tokenAmount.uiAmount || 0;
      const decimals = parsedInfo.tokenAmount.decimals || 9;
      
      if (balance > 0 && mint !== 'So11111111111111111111111111111111111111112') {
        tokens.push({ mint, balance, decimals });
      }
    }
    
    console.log(`📊 Found ${tokens.length} tokens in wallet\n`);
    console.log(`${'='.repeat(80)}\n`);
    
    const results: Array<{
      mint: string;
      balance: number;
      sellable: boolean;
      error?: string;
      priceImpact?: string;
      expectedSol?: number;
    }> = [];
    
    // Check each token
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const position = activePositions[token.mint];
      const symbol = position ? `(from active positions)` : '';
      
      console.log(`[${i + 1}/${tokens.length}] Checking: ${token.mint.slice(0, 8)}...${token.mint.slice(-8)}`);
      console.log(`   Balance: ${token.balance.toFixed(4)} tokens (decimals: ${token.decimals}) ${symbol}`);
      
      const result = await checkTokenSellable(token.mint, token.balance, token.decimals);
      
      if (result.sellable) {
        console.log(`   ✅ SELLABLE via Bags API`);
        console.log(`   📊 Price Impact: ${result.priceImpact}%`);
        if (result.expectedSol) {
          console.log(`   💰 Expected SOL (for 1% test): ${result.expectedSol.toFixed(6)} SOL`);
        }
      } else {
        console.log(`   ❌ NOT SELLABLE via Bags API`);
        if (result.error) {
          console.log(`   ⚠️  Error: ${result.error}`);
        }
      }
      
      results.push({
        mint: token.mint,
        balance: token.balance,
        ...result,
      });
      
      console.log();
      
      // Small delay to avoid rate limiting
      if (i < tokens.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    
    // Summary
    console.log(`${'='.repeat(80)}\n`);
    console.log(`📊 SUMMARY:\n`);
    
    const sellable = results.filter(r => r.sellable);
    const notSellable = results.filter(r => !r.sellable);
    
    console.log(`✅ SELLABLE via Bags API: ${sellable.length}/${results.length}`);
    if (sellable.length > 0) {
      console.log(`\n   Tokens that can be sold:`);
      sellable.forEach((r, idx) => {
        console.log(`   ${idx + 1}. ${r.mint.slice(0, 8)}...${r.mint.slice(-8)}`);
        console.log(`      Balance: ${r.balance.toFixed(4)} tokens`);
        if (r.priceImpact) console.log(`      Price Impact: ${r.priceImpact}%`);
      });
    }
    
    if (notSellable.length > 0) {
      console.log(`\n❌ NOT SELLABLE via Bags API: ${notSellable.length}/${results.length}`);
      console.log(`\n   Tokens that cannot be sold:`);
      notSellable.forEach((r, idx) => {
        console.log(`   ${idx + 1}. ${r.mint.slice(0, 8)}...${r.mint.slice(-8)}`);
        console.log(`      Balance: ${r.balance.toFixed(4)} tokens`);
        if (r.error) console.log(`      Error: ${r.error}`);
      });
    }
    
    console.log(`\n${'='.repeat(80)}\n`);
    
  } catch (error: any) {
    console.error(`❌ Error:`, error?.message || error);
    if (error?.stack) console.error(`Stack:`, error.stack);
    process.exit(1);
  }
}

main().then(() => {
  process.exit(0);
}).catch((e) => {
  console.error(`❌ Failed:`, e);
  process.exit(1);
});
