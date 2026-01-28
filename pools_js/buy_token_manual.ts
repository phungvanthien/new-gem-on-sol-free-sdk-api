#!/usr/bin/env tsx
/**
 * Manual Token Buy Script
 * Buy a specific token with specified SOL amount
 * Uses Jupiter API with retry logic
 */

import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";
import { Connection, Keypair, PublicKey, VersionedTransaction, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";
import axios from "axios";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load env file
dotenv.config({ 
  path: path.join(__dirname, 'all-dex.env'),
  override: true 
});

// Configuration
const TOKEN_MINT = "3Ym277ZXm6Qf5jxB2tTad8XmCudHtNjFHcAmb68Xo5NS";
const AMOUNT_SOL = 0.1; // SOL amount to spend
const SLIPPAGE_BPS = 500; // 5% slippage

const SOL_MINT = "So11111111111111111111111111111111111111112";

async function buyWithJupiter(tokenMint: string, wallet: Keypair, connection: Connection): Promise<string> {
  const amountRaw = Math.floor(AMOUNT_SOL * 1e9);
  
  // Try both lite-api and quote-api for better reliability
  const quoteApis = [
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${tokenMint}&amount=${amountRaw}&slippageBps=${SLIPPAGE_BPS}`,
    `https://quote-api.jup.ag/v6/quote?inputMint=${SOL_MINT}&outputMint=${tokenMint}&amount=${amountRaw}&slippageBps=${SLIPPAGE_BPS}`
  ];
  
  let quote: any = null;
  let quoteError: string | null = null;
  
  // Try each API endpoint with retries
  for (const quoteUrl of quoteApis) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const apiName = quoteUrl.includes('lite-api') ? 'lite-api' : 'quote-api';
        console.log(`   📡 Getting quote from Jupiter ${apiName} (attempt ${attempt}/3)...`);
        
        // Use axios instead of fetch for better network handling
        const quoteResponse = await axios.get(quoteUrl, {
          timeout: 30000,
          headers: {
            'Accept': 'application/json',
          }
        });
        
        if (quoteResponse.status === 200) {
          quote = quoteResponse.data;
          // Handle different response formats
          if (quote.error) {
            quoteError = JSON.stringify(quote.error);
            console.warn(`   ❌ Jupiter quote error: ${quoteError}`);
            quote = null;
            continue;
          }
          // lite-api returns data directly, quote-api returns quote directly
          if (quote.data) quote = quote.data;
          if (quote.outAmount) {
            const expectedTokens = parseFloat(quote.outAmount) / 1e9;
            console.log(`   ✅ Quote received: ${expectedTokens.toFixed(6)} tokens`);
            console.log(`   📊 Price Impact: ${quote.priceImpactPct || 'N/A'}%`);
            break;
          }
        } else {
          console.warn(`   ❌ Jupiter quote failed (HTTP ${quoteResponse.status})`);
        }
      } catch (e: any) {
        console.warn(`   ⚠️ Jupiter quote error (attempt ${attempt}/3):`, e.message || e);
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
    throw new Error(`Failed to get valid quote from Jupiter after all retries${quoteError ? `: ${quoteError}` : ''}`);
  }
  
  // Get swap transaction with retry
  console.log(`   📡 Creating swap transaction...`);
  let swap: any = null;
  
  for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        console.log(`      Attempt ${attempt}/3...`);
        // Try with longer delay between attempts
        if (attempt > 1) {
          await new Promise(r => setTimeout(r, 3000 * attempt));
        }
        // Try lite-api first, then quote-api as fallback
        const swapUrls = [
          'https://lite-api.jup.ag/swap/v1/swap',
          'https://quote-api.jup.ag/v6/swap'
        ];
        
        let swapRes: any = null;
        let lastError: any = null;
        
        for (const swapUrl of swapUrls) {
          try {
            console.log(`         Trying ${swapUrl.includes('lite-api') ? 'lite-api' : 'quote-api'}...`);
            swapRes = await axios.post(swapUrl, {
              quoteResponse: quote,
              userPublicKey: wallet.publicKey.toBase58(),
              wrapAndUnwrapSol: true,
              dynamicComputeUnitLimit: true,
              prioritizationFeeLamports: 'auto',
            }, {
              timeout: 60000, // Increased timeout to 60s
              headers: { 
                'Content-Type': 'application/json',
                'Accept': 'application/json'
              },
              validateStatus: () => true, // Don't throw on non-2xx
            });
            
            if (swapRes.status === 200 && swapRes.data && swapRes.data.swapTransaction) {
              swap = swapRes.data;
              break;
            } else {
              lastError = new Error(`HTTP ${swapRes.status}`);
            }
          } catch (urlError: any) {
            lastError = urlError;
            console.warn(`         ${swapUrl.includes('lite-api') ? 'lite-api' : 'quote-api'} failed:`, urlError.message);
            continue;
          }
        }
        
        if (!swap || !swap.swapTransaction) {
          throw lastError || new Error("Failed to create swap transaction");
        }
        
        break;
    } catch (e: any) {
      if (attempt === 3) throw e;
      console.warn(`      Attempt ${attempt} failed:`, e.message);
      await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
  
  if (!swap || !swap.swapTransaction) {
    throw new Error("Failed to create swap transaction after all retries");
  }
  
  // Sign and send
  console.log(`   ✍️ Signing and sending transaction...`);
  const swapTransactionBuf = Buffer.from(swap.swapTransaction, 'base64');
  const transaction = VersionedTransaction.deserialize(swapTransactionBuf);
  transaction.sign([wallet]);
  
  const sig = await connection.sendRawTransaction(transaction.serialize(), { 
    skipPreflight: true, 
    maxRetries: 5 
  });
  
  console.log(`   ✅ Transaction sent: ${sig}`);
  
  // Wait for confirmation
  console.log(`   ⏳ Waiting for confirmation...`);
  await connection.confirmTransaction(sig, 'confirmed');
  
  return sig;
}

async function buyToken() {
  try {
    // Check required env vars
    const privateKey = process.env.TRADING_PRIVATE_KEY;
    if (!privateKey) {
      throw new Error("TRADING_PRIVATE_KEY not set in all-dex.env");
    }

    // Initialize wallet
    const wallet = Keypair.fromSecretKey(bs58.decode(privateKey));
    console.log(`✅ Wallet: ${wallet.publicKey.toBase58()}`);

    // Initialize connection
    const rpc = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
    const connection = new Connection(rpc, "confirmed");
    console.log(`✅ RPC: ${rpc}`);

    console.log(`\n💰 Buying ${AMOUNT_SOL} SOL worth of token`);
    console.log(`   Token: ${TOKEN_MINT.slice(0, 8)}...${TOKEN_MINT.slice(-8)}`);
    console.log(`   Mint: ${TOKEN_MINT}\n`);
    
    const sig = await buyWithJupiter(TOKEN_MINT, wallet, connection);
    
    console.log(`\n✅ BUY EXECUTED SUCCESSFULLY!`);
    console.log(`📝 Signature: ${sig}`);
    console.log(`🔗 Solscan: https://solscan.io/tx/${sig}`);
    console.log(`💰 Amount: ${AMOUNT_SOL} SOL`);

    return sig;

  } catch (error: any) {
    console.error(`\n❌ Error:`, error.message || error);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  }
}

// Run
buyToken();
