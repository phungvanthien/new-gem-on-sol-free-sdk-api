#!/usr/bin/env tsx
/**
 * Test script to buy 0.05 SOL from a specific pool
 */

import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';
import { Connection, PublicKey, Keypair, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";
import { bagsTrade } from "./integrations/bags.js";
import { tryRaydiumDirectSwapExactIn } from "./raydium_direct_swap.js";
import { vendorBuildAndSend } from "./dex_swap/vendor_solana_trade.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, 'all-dex.env'), override: true });

const POOL_ADDRESS = "CnGWRrq574E1diysNCPNGAgSx95MEWdqBLWxUMyaCZuu";
const AMOUNT_SOL = 0.05;

async function getPoolInfo(poolAddress: string) {
  const rpc = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
  const connection = new Connection(rpc);
  
  console.log(`🔍 Fetching pool info for ${poolAddress}...`);
  
  try {
    const poolAccount = await connection.getParsedAccountInfo(new PublicKey(poolAddress));
    const poolData = poolAccount.value?.data;
    
    if (!poolData || !('parsed' in poolData)) {
      throw new Error("Pool account not found or not parsed");
    }
    
    console.log("Pool data:", JSON.stringify(poolData, null, 2));
    return poolData;
  } catch (error: any) {
    console.error("Error fetching pool:", error.message);
    throw error;
  }
}

async function findTokenMintFromPool(poolAddress: string): Promise<string | null> {
  const rpc = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
  const connection = new Connection(rpc);
  
  try {
    // Method 1: Try to get pool account data
    console.log("🔍 Method 1: Checking pool account data...");
    const poolAccount = await connection.getParsedAccountInfo(new PublicKey(poolAddress));
    if (poolAccount.value?.data && 'parsed' in poolAccount.value.data) {
      const parsed = (poolAccount.value.data as any).parsed;
      // Try different pool formats
      if (parsed.info?.tokenMint) {
        console.log(`✅ Found token mint in pool data: ${parsed.info.tokenMint}`);
        return parsed.info.tokenMint;
      }
      if (parsed.info?.mintA || parsed.info?.mintB) {
        const mintA = parsed.info.mintA;
        const mintB = parsed.info.mintB;
        // Return the one that's not SOL/wSOL
        const tokenMint = mintA !== "So11111111111111111111111111111111111111112" && 
                         mintA !== "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" ? mintA : mintB;
        if (tokenMint) {
          console.log(`✅ Found token mint: ${tokenMint}`);
          return tokenMint;
        }
      }
    }
    
    // Method 2: Get recent transactions
    console.log("🔍 Method 2: Checking recent transactions...");
    const signatures = await connection.getSignaturesForAddress(
      new PublicKey(poolAddress),
      { limit: 10 }
    );
    
    for (const sig of signatures) {
      const tx = await connection.getParsedTransaction(sig.signature, {
        maxSupportedTransactionVersion: 0
      });
      
      if (!tx) continue;
      
      // Look for token mints in postTokenBalances
      const postBalances = tx.meta?.postTokenBalances || [];
      for (const balance of postBalances) {
        const mint = balance.mint;
        // Skip SOL/wSOL/USDC
        if (mint && 
            mint !== "So11111111111111111111111111111111111111112" && 
            mint !== "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" &&
            mint !== "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB") {
          console.log(`✅ Found token mint from transaction: ${mint}`);
          return mint;
        }
      }
    }
    
    return null;
  } catch (error: any) {
    console.error("Error finding token mint:", error.message);
    return null;
  }
}

async function buyFromPool() {
  try {
    // Initialize wallet
    const privateKey = process.env.TRADING_PRIVATE_KEY;
    if (!privateKey) {
      throw new Error("TRADING_PRIVATE_KEY not set in env");
    }
    
    const wallet = Keypair.fromSecretKey(bs58.decode(privateKey));
    console.log(`✅ Wallet initialized: ${wallet.publicKey.toBase58()}`);
    
    // Find token mint from pool
    const tokenMint = await findTokenMintFromPool(POOL_ADDRESS);
    if (!tokenMint) {
      throw new Error("Could not determine token mint from pool. Please provide token mint address.");
    }
    
    console.log(`\n💰 Attempting to buy ${AMOUNT_SOL} SOL worth of token ${tokenMint}...`);
    console.log(`🏊 Pool address: ${POOL_ADDRESS}\n`);
    
    const rpc = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
    const connection = new Connection(rpc);
    
    // Try Bags API first (if enabled)
    if (process.env.BAGS_ENABLED === '1' && process.env.BAGS_API_KEY) {
      console.log("🔄 Trying Bags API...");
      try {
        const bagsResult = await bagsTrade({
          apiKey: process.env.BAGS_API_KEY,
          baseUrl: process.env.BAGS_BASE_URL || 'https://public-api-v2.bags.fm',
          tradePath: process.env.BAGS_TRADE_PATH || '/api/v1/trade/swap',
          inputMint: 'So11111111111111111111111111111111111111112',
          outputMint: tokenMint,
          inAmount: String(Math.floor(AMOUNT_SOL * 1e9)),
          fromAddress: wallet.publicKey.toBase58(),
          slippageBps: 500,
          connection: connection, // Required for SDK
        });
        
        // Sign and send transaction
        const { VersionedTransaction } = await import("@solana/web3.js");
        const buf = Buffer.from(bagsResult.swapTransaction, 'base64');
        let tx: any;
        try {
          tx = VersionedTransaction.deserialize(buf);
          tx.sign([wallet]);
        } catch {
          const { Transaction } = await import("@solana/web3.js");
          tx = Transaction.from(buf);
          tx.sign(wallet);
        }
        
        const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
        console.log(`✅ BUY executed via Bags API!`);
        console.log(`📝 Transaction signature: ${sig}`);
        console.log(`🔗 View on Solscan: https://solscan.io/tx/${sig}`);
        return;
      } catch (error: any) {
        console.warn(`⚠️ Bags API failed:`, error.message);
      }
    }
    
    // Fallback: Try Jupiter API
    console.log("🔄 Trying Jupiter API...");
    try {
      // Get quote with timeout
      const quoteUrl = `https://quote-api.jup.ag/v6/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${tokenMint}&amount=${Math.floor(AMOUNT_SOL * 1e9)}&slippageBps=500`;
      console.log(`   Getting quote from: ${quoteUrl}`);
      const quoteRes = await fetch(quoteUrl, { 
        signal: AbortSignal.timeout(30000),
        headers: { 'Accept': 'application/json' }
      });
      if (!quoteRes.ok) {
        const errorText = await quoteRes.text().catch(() => '');
        throw new Error(`Jupiter quote failed: ${quoteRes.status} - ${errorText.slice(0, 200)}`);
      }
      const quote = await quoteRes.json();
      
      if (quote.error) {
        throw new Error(`Jupiter quote error: ${quote.error}`);
      }
      
      console.log(`   ✅ Got quote: ${quote.outAmount} tokens for ${AMOUNT_SOL} SOL`);
      
      // Get swap transaction
      console.log(`   Getting swap transaction...`);
      const swapUrl = 'https://quote-api.jup.ag/v6/swap';
      const swapRes = await fetch(swapUrl, {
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
        throw new Error(`Jupiter swap failed: ${swapRes.status} - ${errorText.slice(0, 200)}`);
      }
      const swap = await swapRes.json();
      
      if (!swap.swapTransaction) {
        throw new Error(`Jupiter swap: missing swapTransaction`);
      }
      
      console.log(`   ✅ Got swap transaction`);
      
      // Sign and send
      const { VersionedTransaction } = await import("@solana/web3.js");
      const swapTransactionBuf = Buffer.from(swap.swapTransaction, 'base64');
      const transaction = VersionedTransaction.deserialize(swapTransactionBuf);
      transaction.sign([wallet]);
      
      const sig = await connection.sendRawTransaction(transaction.serialize(), { skipPreflight: true, maxRetries: 5 });
      console.log(`✅ BUY executed via Jupiter API!`);
      console.log(`📝 Transaction signature: ${sig}`);
      console.log(`🔗 View on Solscan: https://solscan.io/tx/${sig}`);
      return;
    } catch (error: any) {
      console.warn(`⚠️ Jupiter API failed:`, error.message);
    }
    
    // Fallback: Try Raydium direct swap
    console.log("🔄 Trying Raydium direct swap...");
    try {
      const result = await tryRaydiumDirectSwapExactIn({
        connection,
        wallet,
        poolId: POOL_ADDRESS,
        inputMint: 'So11111111111111111111111111111111111111112',
        outputMint: tokenMint,
        amountInRaw: BigInt(Math.floor(AMOUNT_SOL * 1e9)),
        slippageBps: 500,
      });
      
      console.log(`✅ BUY executed via Raydium direct swap!`);
      console.log(`📝 Transaction signatures: ${result.txIds.join(', ')}`);
      console.log(`🏊 Pool type: ${result.poolType}`);
      for (const sig of result.txIds) {
        console.log(`🔗 View on Solscan: https://solscan.io/tx/${sig}`);
      }
      return;
    } catch (error: any) {
      console.warn(`⚠️ Raydium direct swap failed:`, error.message);
    }
    
    // Fallback: Try vendor-solana-trade with different markets
    console.log("🔄 Trying vendor-solana-trade with RAYDIUM_AMM...");
    try {
      const { VendorMarkets } = await import("./dex_swap/vendor_solana_trade.js");
      const result = await vendorBuildAndSend({
        connection,
        wallet,
        market: VendorMarkets.RAYDIUM_AMM,
        direction: "buy",
        mint: tokenMint,
        amount: AMOUNT_SOL,
        slippageBps: 500,
        poolId: POOL_ADDRESS,
        priorityFeeSol: 0.0001,
      });
      
      console.log(`✅ BUY executed via vendor-solana-trade (RAYDIUM_AMM)!`);
      console.log(`📝 Transaction signatures: ${result.txIds.join(', ')}`);
      for (const sig of result.txIds) {
        console.log(`🔗 View on Solscan: https://solscan.io/tx/${sig}`);
      }
      return;
    } catch (error: any) {
      console.warn(`⚠️ vendor-solana-trade (RAYDIUM_AMM) failed:`, error.message);
    }
    
    console.log("❌ Could not execute buy. Please check logs above for details.");
    
  } catch (error: any) {
    console.error("❌ Error:", error.message);
    console.error(error.stack);
  }
}

buyFromPool();
