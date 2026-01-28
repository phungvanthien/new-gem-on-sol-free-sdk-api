#!/usr/bin/env tsx
/**
 * Script to sell all non-SOL tokens in wallet to SOL using Bags SDK
 */

import { BagsSDK } from '@bagsfm/bags-sdk';
import { Connection, PublicKey, Keypair, clusterApiUrl, VersionedTransaction, Transaction } from '@solana/web3.js';
import * as dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import bs58 from 'bs58';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
const envFile = process.env.ENV_FILE || 'all-dex.env';
const envPath = path.join(__dirname, envFile);
dotenv.config({ path: envPath });

const RPC_CONNECTION = process.env.RPC_CONNECTION || clusterApiUrl('mainnet-beta');
const connection = new Connection(RPC_CONNECTION, 'confirmed');

// Initialize trading wallet
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY;
if (!TRADING_PRIVATE_KEY) {
  console.error('❌ TRADING_PRIVATE_KEY not found');
  process.exit(1);
}

const BAGS_API_KEY = process.env.BAGS_API_KEY;
if (!BAGS_API_KEY) {
  console.error('❌ BAGS_API_KEY not found');
  process.exit(1);
}

const secretKey = bs58.decode(TRADING_PRIVATE_KEY);
const tradingWallet = Keypair.fromSecretKey(secretKey);
const walletAddress = tradingWallet.publicKey.toBase58();

// Initialize Bags SDK
const sdk = new BagsSDK(BAGS_API_KEY, connection, 'confirmed');

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SLIPPAGE_BPS = 500; // 5% slippage
const DELAY_BETWEEN_SELLS_MS = 2000; // 2 seconds delay between sells

console.log(`🔍 Selling all non-SOL tokens to SOL using Bags SDK\n`);
console.log(`Wallet: ${walletAddress}`);
console.log(`Slippage: ${SLIPPAGE_BPS / 100}%`);
console.log(`Delay between sells: ${DELAY_BETWEEN_SELLS_MS / 1000}s\n`);

interface TokenInfo {
  mint: string;
  balance: number;
  decimals: number;
  symbol?: string;
  name?: string;
}

interface SellResult {
  mint: string;
  success: boolean;
  signature?: string;
  error?: string;
  solReceived?: number;
  priceImpact?: string;
}

async function getTokenAccounts(): Promise<TokenInfo[]> {
  console.log('📋 Fetching token accounts...\n');
  
  const tokenAccounts = await connection.getParsedTokenAccountsByOwner(
    tradingWallet.publicKey,
    { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
  );

  const tokens: TokenInfo[] = [];

  for (const account of tokenAccounts.value) {
    const parsedInfo = account.account.data.parsed.info;
    const mint = parsedInfo.mint;
    const balance = parsedInfo.tokenAmount.uiAmount || 0;
    const decimals = parsedInfo.tokenAmount.decimals || 9;

    // Skip SOL and zero balances
    if (mint === SOL_MINT || balance <= 0) {
      continue;
    }

    tokens.push({
      mint,
      balance,
      decimals,
    });
  }

  return tokens;
}

async function sellTokenToSol(token: TokenInfo): Promise<SellResult> {
  const { mint, balance, decimals } = token;
  const amountRaw = Math.floor(balance * Math.pow(10, decimals));

  console.log(`\n💰 Selling ${mint.slice(0, 8)}...${mint.slice(-8)}`);
  console.log(`   Balance: ${balance.toFixed(4)} tokens`);
  console.log(`   Amount (raw): ${amountRaw}`);

  try {
    // Step 1: Get quote using SDK
    console.log(`   📡 Getting quote from Bags SDK...`);
    const quote = await sdk.trade.getQuote({
      inputMint: new PublicKey(mint),
      outputMint: new PublicKey(SOL_MINT),
      amount: amountRaw,
      slippageMode: 'manual',
      slippageBps: SLIPPAGE_BPS,
    });

    const expectedSol = parseFloat(quote.outAmount) / 1e9;
    const priceImpact = quote.priceImpactPct || 'N/A';
    
    console.log(`   ✅ Quote received:`);
    console.log(`      Expected SOL: ${expectedSol.toFixed(6)} SOL`);
    console.log(`      Price Impact: ${priceImpact}%`);

    // Step 2: Create swap transaction using SDK
    console.log(`   📡 Creating swap transaction...`);
    const swapResult = await sdk.trade.createSwapTransaction({
      quoteResponse: quote,
      userPublicKey: tradingWallet.publicKey,
    });

    console.log(`   ✅ Transaction created`);
    if (swapResult.computeUnitLimit) {
      console.log(`      Compute Units: ${swapResult.computeUnitLimit}`);
    }
    if (swapResult.prioritizationFeeLamports) {
      console.log(`      Priority Fee: ${swapResult.prioritizationFeeLamports} lamports`);
    }

    // Step 3: Sign transaction
    swapResult.transaction.sign([tradingWallet]);

    // Step 4: Send transaction
    console.log(`   📤 Sending transaction...`);
    const signature = await connection.sendRawTransaction(
      swapResult.transaction.serialize(),
      {
        skipPreflight: true,
        maxRetries: 5,
      }
    );

    console.log(`   ✅ Transaction sent: ${signature}`);
    console.log(`   🔗 https://solscan.io/tx/${signature}`);

    // Wait for confirmation
    await new Promise(resolve => setTimeout(resolve, 2000));

    return {
      mint,
      success: true,
      signature,
      solReceived: expectedSol,
      priceImpact: String(priceImpact),
    };
  } catch (error: any) {
    const errorMsg = error?.message || String(error);
    console.log(`   ❌ Error: ${errorMsg}`);

    // Check for rate limit
    if (errorMsg.includes('429') || errorMsg.includes('Rate limit') || errorMsg.includes('rate limit')) {
      console.log(`   ⚠️  Rate limit hit, will retry later`);
    }

    return {
      mint,
      success: false,
      error: errorMsg,
    };
  }
}

async function main() {
  try {
    // Get SOL balance before
    const solBefore = await connection.getBalance(tradingWallet.publicKey);
    console.log(`💰 SOL balance before: ${(solBefore / 1e9).toFixed(6)} SOL\n`);

    // Get all token accounts
    const tokens = await getTokenAccounts();

    if (tokens.length === 0) {
      console.log('✅ No tokens found in wallet (excluding SOL)');
      return;
    }

    console.log(`📊 Found ${tokens.length} token(s) to sell:\n`);
    tokens.forEach((token, idx) => {
      console.log(`   ${idx + 1}. ${token.mint.slice(0, 8)}...${token.mint.slice(-8)}: ${token.balance.toFixed(4)} tokens`);
    });

    console.log(`\n${'='.repeat(80)}\n`);

    // Sell each token
    const results: SellResult[] = [];
    const failedTokens: TokenInfo[] = [];

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const result = await sellTokenToSol(token);
      results.push(result);

      if (!result.success) {
        failedTokens.push(token);
      }

      // Delay before next sell (except for last token)
      if (i < tokens.length - 1) {
        console.log(`\n⏳ Waiting ${DELAY_BETWEEN_SELLS_MS / 1000}s before next sell...`);
        await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_SELLS_MS));
      }
    }

    // Get SOL balance after
    await new Promise(resolve => setTimeout(resolve, 3000)); // Wait for transactions to settle
    const solAfter = await connection.getBalance(tradingWallet.publicKey);

    // Summary
    console.log(`\n${'='.repeat(80)}\n`);
    console.log(`📊 SUMMARY:\n`);

    const successful = results.filter(r => r.success);
    const failed = results.filter(r => !r.success);

    console.log(`✅ Successful sells: ${successful.length}/${results.length}`);
    if (successful.length > 0) {
      let totalSolReceived = 0;
      successful.forEach((r, idx) => {
        const sol = r.solReceived || 0;
        totalSolReceived += sol;
        console.log(`   ${idx + 1}. ${r.mint.slice(0, 8)}...${r.mint.slice(-8)}`);
        console.log(`      SOL received: ${sol.toFixed(6)} SOL`);
        if (r.priceImpact) console.log(`      Price Impact: ${r.priceImpact}%`);
        if (r.signature) console.log(`      TX: ${r.signature}`);
      });
      console.log(`\n   💰 Total SOL received: ${totalSolReceived.toFixed(6)} SOL`);
    }

    if (failed.length > 0) {
      console.log(`\n❌ Failed sells: ${failed.length}/${results.length}`);
      failed.forEach((r, idx) => {
        console.log(`   ${idx + 1}. ${r.mint.slice(0, 8)}...${r.mint.slice(-8)}`);
        console.log(`      Error: ${r.error}`);
      });
    }

    console.log(`\n💰 SOL balance:`);
    console.log(`   Before: ${(solBefore / 1e9).toFixed(6)} SOL`);
    console.log(`   After:  ${(solAfter / 1e9).toFixed(6)} SOL`);
    console.log(`   Change: ${((solAfter - solBefore) / 1e9).toFixed(6)} SOL`);

    console.log(`\n${'='.repeat(80)}\n`);

    // Save results to file
    const resultsPath = path.join(__dirname, 'sell_all_results.json');
    fs.writeFileSync(
      resultsPath,
      JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          wallet: walletAddress,
          solBefore: solBefore / 1e9,
          solAfter: solAfter / 1e9,
          results,
        },
        null,
        2
      )
    );
    console.log(`💾 Results saved to: ${resultsPath}\n`);

    if (failedTokens.length > 0) {
      console.log(`⚠️  ${failedTokens.length} token(s) failed to sell. You can retry manually.`);
      process.exit(1);
    } else {
      console.log(`✅ All tokens sold successfully!`);
    }
  } catch (error: any) {
    console.error(`\n❌ Fatal error:`, error?.message || error);
    if (error?.stack) {
      console.error(`Stack:`, error.stack);
    }
    process.exit(1);
  }
}

main();
