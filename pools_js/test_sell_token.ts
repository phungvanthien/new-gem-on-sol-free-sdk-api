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

console.log(`🔍 Testing SELL for wallet: ${walletAddress}\n`);

// Read active positions
const activePositionsPath = path.join(__dirname, "active_positions.json");
let activePositions: any = {};
if (fs.existsSync(activePositionsPath)) {
  activePositions = JSON.parse(fs.readFileSync(activePositionsPath, "utf-8"));
}

// Get token mint from command line or use first token
const tokenMint = process.argv[2] || Object.keys(activePositions)[0];
const sellPercent = Number(process.argv[3]) || 10; // Default: sell 10%

if (!tokenMint) {
  console.error("❌ No token found in active positions. Please provide token mint as argument.");
  console.log("Usage: npx tsx test_sell_token.ts <TOKEN_MINT> [SELL_PERCENT]");
  process.exit(1);
}

console.log(`📊 Token to sell: ${tokenMint}`);
console.log(`💰 Sell percentage: ${sellPercent}%\n`);

// Import executeSell function logic
async function testSell() {
  try {
    console.log(`💰 Attempting to sell ${sellPercent}% of token ${tokenMint.slice(0, 8)}...`);
    
    // Get token balance
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(
      tradingWallet.publicKey,
      { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
    );
    
    let tokenBalance = 0;
    let tokenDecimals = 9;
    let tokenSymbol = tokenMint.slice(0, 8);
    
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      if (parsedInfo.mint === tokenMint) {
        tokenBalance = parsedInfo.tokenAmount.uiAmount || 0;
        tokenDecimals = parsedInfo.tokenAmount.decimals || 9;
        break;
      }
    }
    
    if (tokenBalance <= 0) {
      console.warn(`❌ No balance found for token ${tokenMint}`);
      console.log(`\n📋 Available tokens in wallet:`);
      for (const account of tokenAccounts.value) {
        const parsedInfo = account.account.data.parsed.info;
        const mint = parsedInfo.mint;
        const balance = parsedInfo.tokenAmount.uiAmount || 0;
        if (balance > 0) {
          console.log(`   - ${mint.slice(0, 8)}...${mint.slice(-8)}: ${balance.toFixed(4)} tokens`);
        }
      }
      process.exit(1);
    }
    
    console.log(`✅ Token balance found: ${tokenBalance.toFixed(4)} tokens (decimals: ${tokenDecimals})`);
    console.log(`📊 Amount to sell: ${(tokenBalance * sellPercent / 100).toFixed(4)} tokens\n`);
    
    // Get SOL balance before
    const solBefore = await connection.getBalance(tradingWallet.publicKey);
    console.log(`💰 SOL balance before: ${(solBefore / 1e9).toFixed(6)} SOL\n`);
    
    // Import Bags API integration
    const bags = await import('./integrations/bags.js');
    const { VersionedTransaction, Transaction } = await import("@solana/web3.js");
    
    // Calculate amount to sell in raw units
    const bagsAmountRaw = Math.floor((tokenBalance * sellPercent / 100) * Math.pow(10, tokenDecimals));
    
    console.log(`🛍️ [Bags] Attempting SELL swap via Bags API...`);
    console.log(`   Input: ${bagsAmountRaw} raw units (${(bagsAmountRaw / Math.pow(10, tokenDecimals)).toFixed(4)} tokens)`);
    console.log(`   Output: SOL\n`);
    
    // Try Bags API
    if ((process.env.BAGS_ENABLED || '0') === '1' && process.env.BAGS_API_KEY) {
      try {
        const r = await bags.bagsTrade({
          apiKey: process.env.BAGS_API_KEY!,
          baseUrl: process.env.BAGS_BASE_URL || 'https://public-api-v2.bags.fm',
          tradePath: process.env.BAGS_TRADE_PATH || '/api/v1/trade/swap',
          inputMint: tokenMint,
          outputMint: 'So11111111111111111111111111111111111111112',
          inAmount: String(bagsAmountRaw),
          fromAddress: tradingWallet.publicKey.toBase58(),
          slippageBps: 500, // 5% slippage
          slippageMode: 'manual',
          connection: connection, // Required for SDK
        });
        
        if (r.priceImpactPct) {
          console.log(`📊 [Bags] Price Impact: ${r.priceImpactPct}%`);
        }
        if (r.outAmount) {
          const expectedSol = parseFloat(r.outAmount) / 1e9;
          console.log(`📊 [Bags] Expected Output: ${expectedSol.toFixed(6)} SOL`);
        }
        
        // Deserialize and sign transaction
        const buf = Buffer.from(r.swapTransaction, 'base64');
        if (!buf || buf.length === 0) {
          throw new Error('Empty swapTransaction buffer');
        }
        
        let tx: any;
        try {
          tx = VersionedTransaction.deserialize(buf);
          tx.sign([tradingWallet]);
          console.log(`✅ Transaction deserialized as VersionedTransaction (${buf.length} bytes)`);
        } catch (e1: any) {
          try {
            tx = Transaction.from(buf);
            tx.sign(tradingWallet);
            console.log(`✅ Transaction deserialized as Transaction (${buf.length} bytes)`);
          } catch (e2: any) {
            throw new Error(`Failed to deserialize: VersionedTransaction error: ${e1?.message}, Transaction error: ${e2?.message}`);
          }
        }
        
        // Send transaction
        console.log(`\n📤 Sending transaction...`);
        const sig = await connection.sendRawTransaction(tx.serialize(), { 
          skipPreflight: true, 
          maxRetries: 5 
        });
        
        console.log(`\n✅ SELL transaction sent successfully!`);
        console.log(`📝 Transaction signature: ${sig}`);
        console.log(`🔗 View on Solscan: https://solscan.io/tx/${sig}`);
        
        // Wait for confirmation
        console.log(`\n⏳ Waiting for confirmation...`);
        await new Promise((r) => setTimeout(r, 3000));
        
        // Check SOL balance after
        const solAfter = await connection.getBalance(tradingWallet.publicKey);
        const receivedSol = (solAfter - solBefore) / 1e9;
        
        console.log(`\n💰 SOL balance after: ${(solAfter / 1e9).toFixed(6)} SOL`);
        console.log(`✅ Received: ${receivedSol.toFixed(6)} SOL`);
        
        // Check transaction status
        const status = await connection.getSignatureStatus(sig);
        if (status.value?.err) {
          console.log(`\n⚠️ Transaction error: ${JSON.stringify(status.value.err)}`);
        } else if (status.value?.confirmationStatus) {
          console.log(`✅ Transaction status: ${status.value.confirmationStatus}`);
        }
        
        console.log(`\n✅ SELL test completed successfully!`);
        
      } catch (error: any) {
        const errorMsg = error?.message || String(error);
        console.error(`\n❌ Bags API SELL failed:`, errorMsg);
        
        // Check if it's a rate limit error
        if (errorMsg.includes('429') || errorMsg.includes('Rate limit')) {
          console.log(`\n⚠️ Rate limit exceeded. Please try again later.`);
          console.log(`   The API limit will reset at the time shown in the error message.`);
        }
        
        if (error?.stack) console.error(`Stack:`, error.stack);
        process.exit(1);
      }
    } else {
      console.error(`❌ Bags API not enabled or API key not found`);
      console.log(`   BAGS_ENABLED=${process.env.BAGS_ENABLED}`);
      console.log(`   BAGS_API_KEY=${!!process.env.BAGS_API_KEY}`);
      process.exit(1);
    }
    
  } catch (error: any) {
    console.error(`❌ Error:`, error?.message || error);
    if (error?.stack) console.error(`Stack:`, error.stack);
    process.exit(1);
  }
}

testSell().then(() => {
  console.log(`\n✅ Test completed!`);
  process.exit(0);
}).catch((e) => {
  console.error(`\n❌ Test failed:`, e);
  process.exit(1);
});
