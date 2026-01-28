#!/usr/bin/env tsx
/**
 * Simple test script to buy 0.05 SOL from pool using Jupiter API
 */

import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';
import { Connection, PublicKey, Keypair, VersionedTransaction, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, 'all-dex.env'), override: true });

const POOL_ADDRESS = "CnGWRrq574E1diysNCPNGAgSx95MEWdqBLWxUMyaCZuu";
const AMOUNT_SOL = 0.05;

async function findTokenMint(poolAddress: string): Promise<string | null> {
  const rpc = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
  const connection = new Connection(rpc);
  
  try {
    const signatures = await connection.getSignaturesForAddress(
      new PublicKey(poolAddress),
      { limit: 10 }
    );
    
    for (const sig of signatures) {
      const tx = await connection.getParsedTransaction(sig.signature, {
        maxSupportedTransactionVersion: 0
      });
      
      if (!tx) continue;
      const postBalances = tx.meta?.postTokenBalances || [];
      for (const balance of postBalances) {
        const mint = balance.mint;
        if (mint && 
            mint !== "So11111111111111111111111111111111111111112" && 
            mint !== "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" &&
            mint !== "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB") {
          return mint;
        }
      }
    }
    return null;
  } catch (error: any) {
    console.error("Error:", error.message);
    return null;
  }
}

async function buyWithJupiter(tokenMint: string, wallet: Keypair, connection: Connection) {
  const amountRaw = Math.floor(AMOUNT_SOL * 1e9);
  
  // Get quote with retry
  let quote: any = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      console.log(`   Attempt ${attempt}/3: Getting quote...`);
      const quoteUrl = `https://quote-api.jup.ag/v6/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${tokenMint}&amount=${amountRaw}&slippageBps=500`;
      
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      
      const quoteRes = await fetch(quoteUrl, { 
        signal: controller.signal,
        headers: { 'Accept': 'application/json' }
      });
      clearTimeout(timeout);
      
      if (!quoteRes.ok) {
        const errorText = await quoteRes.text().catch(() => '');
        throw new Error(`HTTP ${quoteRes.status}: ${errorText.slice(0, 200)}`);
      }
      
      quote = await quoteRes.json();
      if (quote.error) {
        throw new Error(`Quote error: ${quote.error}`);
      }
      break;
    } catch (error: any) {
      if (attempt === 3) throw error;
      console.warn(`   Attempt ${attempt} failed:`, error.message);
      await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
  
  if (!quote || !quote.outAmount) {
    throw new Error("Failed to get valid quote");
  }
  
  console.log(`   ✅ Got quote: ${quote.outAmount} tokens for ${AMOUNT_SOL} SOL`);
  
  // Get swap transaction
  console.log(`   Getting swap transaction...`);
  const swapRes = await fetch('https://quote-api.jup.ag/v6/swap', {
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
    signal: AbortSignal.timeout(30000),
  });
  
  if (!swapRes.ok) {
    const errorText = await swapRes.text().catch(() => '');
    throw new Error(`Swap failed: ${swapRes.status} - ${errorText.slice(0, 200)}`);
  }
  
  const swap = await swapRes.json();
  if (!swap.swapTransaction) {
    throw new Error("Missing swapTransaction in response");
  }
  
  // Sign and send
  console.log(`   Signing and sending transaction...`);
  const swapTransactionBuf = Buffer.from(swap.swapTransaction, 'base64');
  const transaction = VersionedTransaction.deserialize(swapTransactionBuf);
  transaction.sign([wallet]);
  
  const sig = await connection.sendRawTransaction(transaction.serialize(), { 
    skipPreflight: true, 
    maxRetries: 5 
  });
  
  console.log(`   ✅ Transaction sent: ${sig}`);
  
  // Wait for confirmation
  console.log(`   Waiting for confirmation...`);
  await connection.confirmTransaction(sig, 'confirmed');
  
  return sig;
}

async function main() {
  try {
    const privateKey = process.env.TRADING_PRIVATE_KEY;
    if (!privateKey) {
      throw new Error("TRADING_PRIVATE_KEY not set");
    }
    
    const wallet = Keypair.fromSecretKey(bs58.decode(privateKey));
    console.log(`✅ Wallet: ${wallet.publicKey.toBase58()}`);
    
    const tokenMint = await findTokenMint(POOL_ADDRESS);
    if (!tokenMint) {
      throw new Error("Could not find token mint");
    }
    
    console.log(`✅ Token mint: ${tokenMint}`);
    console.log(`💰 Buying ${AMOUNT_SOL} SOL worth...\n`);
    
    const rpc = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
    const connection = new Connection(rpc);
    
    const sig = await buyWithJupiter(tokenMint, wallet, connection);
    
    console.log(`\n✅ BUY EXECUTED SUCCESSFULLY!`);
    console.log(`📝 Signature: ${sig}`);
    console.log(`🔗 Solscan: https://solscan.io/tx/${sig}`);
    
  } catch (error: any) {
    console.error(`\n❌ Error:`, error.message);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  }
}

main();
