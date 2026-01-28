#!/usr/bin/env tsx
/**
 * Simple Token Buy Script
 * Uses the same logic as the main bot's executeBuy function
 */

import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";
import { Connection, Keypair, PublicKey, VersionedTransaction, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";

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

const SOL_MINT = "So11111111111111111111111111111111111111112";

async function buyToken() {
  try {
    const privateKey = process.env.TRADING_PRIVATE_KEY;
    if (!privateKey) {
      throw new Error("TRADING_PRIVATE_KEY not set");
    }

    const wallet = Keypair.fromSecretKey(bs58.decode(privateKey));
    console.log(`✅ Wallet: ${wallet.publicKey.toBase58()}`);

    const rpc = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
    const connection = new Connection(rpc, "confirmed");
    console.log(`✅ RPC: ${rpc}`);

    const amountRaw = Math.floor(AMOUNT_SOL * 1e9);
    console.log(`\n💰 Buying ${AMOUNT_SOL} SOL worth of token ${TOKEN_MINT.slice(0, 8)}...${TOKEN_MINT.slice(-8)}`);

    // Get quote - try multiple endpoints
    let quote: any = null;
    const quoteUrls = [
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${TOKEN_MINT}&amount=${amountRaw}&slippageBps=500`,
      `https://quote-api.jup.ag/v6/quote?inputMint=${SOL_MINT}&outputMint=${TOKEN_MINT}&amount=${amountRaw}&slippageBps=500`
    ];
    
    console.log(`📡 Getting quote...`);
    for (const quoteUrl of quoteUrls) {
      try {
        const apiName = quoteUrl.includes('lite-api') ? 'lite-api' : 'quote-api';
        console.log(`   Trying ${apiName}...`);
        const quoteRes = await fetch(quoteUrl, {
          signal: AbortSignal.timeout(30000),
          headers: { 'Accept': 'application/json' }
        });

        if (quoteRes.ok) {
          quote = await quoteRes.json();
          // Handle different response formats
          if (quote.data) quote = quote.data;
          if (quote.error) {
            console.warn(`   ${apiName} error: ${quote.error}`);
            continue;
          }
          if (quote.outAmount) {
            console.log(`   ✅ Quote received from ${apiName}`);
            break;
          }
        } else {
          const errorText = await quoteRes.text().catch(() => '');
          console.warn(`   ${apiName} failed: ${quoteRes.status} - ${errorText.slice(0, 100)}`);
        }
      } catch (e: any) {
        console.warn(`   ${apiName} error:`, e.message);
      }
    }

    if (!quote || !quote.outAmount) {
      throw new Error(`Failed to get quote from all endpoints. Token may not be tradable on Jupiter.`);
    }

    const expectedTokens = parseFloat(quote.outAmount) / 1e9;
    console.log(`✅ Quote: ${expectedTokens.toFixed(6)} tokens`);
    console.log(`📊 Price Impact: ${quote.priceImpactPct || 'N/A'}%`);

    // Get swap transaction - use quote-api.jup.ag (v6 swap endpoint)
    console.log(`📡 Creating swap transaction...`);
    
    // Try multiple times with different endpoints
    const swapEndpoints = [
      'https://quote-api.jup.ag/v6/swap',
      'https://api.jup.ag/swap/v1/swap', // Alternative endpoint
    ];
    
    let swap: any = null;
    for (const endpoint of swapEndpoints) {
      try {
        console.log(`   Trying ${endpoint}...`);
        const swapRes = await fetch(endpoint, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify({
            quoteResponse: quote,
            userPublicKey: wallet.publicKey.toBase58(),
            wrapAndUnwrapSol: true,
            dynamicComputeUnitLimit: true,
            prioritizationFeeLamports: 'auto',
          }),
          signal: AbortSignal.timeout(60000),
        });

        if (swapRes.ok) {
          swap = await swapRes.json();
          if (swap.swapTransaction) {
            console.log(`   ✅ Swap transaction created from ${endpoint}`);
            break;
          }
        } else {
          const errorText = await swapRes.text().catch(() => '');
          console.warn(`   ⚠️ ${endpoint} failed: ${swapRes.status} - ${errorText.slice(0, 100)}`);
        }
      } catch (e: any) {
        console.warn(`   ⚠️ ${endpoint} error:`, e.message);
      }
    }

    if (!swap || !swap.swapTransaction) {
      throw new Error("Failed to create swap transaction from all endpoints");
    }

    // Sign and send
    console.log(`✍️ Signing and sending transaction...`);
    const swapTransactionBuf = Buffer.from(swap.swapTransaction, 'base64');
    const transaction = VersionedTransaction.deserialize(swapTransactionBuf);
    transaction.sign([wallet]);

    const sig = await connection.sendRawTransaction(transaction.serialize(), { 
      skipPreflight: true, 
      maxRetries: 5 
    });

    console.log(`✅ Transaction sent: ${sig}`);
    console.log(`🔗 https://solscan.io/tx/${sig}`);

    // Wait for confirmation
    console.log(`⏳ Waiting for confirmation...`);
    const confirmation = await connection.confirmTransaction(sig, 'confirmed');
    
    if (confirmation.value.err) {
      throw new Error(`Transaction failed: ${JSON.stringify(confirmation.value.err)}`);
    }

    console.log(`\n✅ BUY EXECUTED SUCCESSFULLY!`);
    console.log(`📝 Signature: ${sig}`);
    console.log(`🔗 Solscan: https://solscan.io/tx/${sig}`);
    console.log(`💰 Amount: ${AMOUNT_SOL} SOL`);
    console.log(`📊 Expected tokens: ${expectedTokens.toFixed(6)}`);

    return sig;

  } catch (error: any) {
    console.error(`\n❌ Error:`, error.message || error);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  }
}

buyToken();
