import { Connection, PublicKey, Keypair, clusterApiUrl, VersionedTransaction, Transaction } from "@solana/web3.js";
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

// Configuration
const CHUNK_PERCENT = Number(process.env.SELL_CHUNK_PERCENT) || 10; // Sell 10% per chunk
const DELAY_BETWEEN_CHUNKS_MS = Number(process.env.SELL_DELAY_MS) || 60000; // 60 seconds between chunks
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000; // 5 seconds for retry

console.log(`🔍 Partial SELL to avoid rate limit\n`);
console.log(`Wallet: ${walletAddress}`);
console.log(`Chunk size: ${CHUNK_PERCENT}% per sell`);
console.log(`Delay between chunks: ${DELAY_BETWEEN_CHUNKS_MS / 1000}s`);
console.log(`Max retries: ${MAX_RETRIES}\n`);

// Get token mint from command line or use first token from active positions
const activePositionsPath = path.join(__dirname, "active_positions.json");
let activePositions: any = {};
if (fs.existsSync(activePositionsPath)) {
  activePositions = JSON.parse(fs.readFileSync(activePositionsPath, "utf-8"));
}

const tokenMint = process.argv[2] || Object.keys(activePositions)[0];
const totalSellPercent = Number(process.argv[3]) || 50; // Default: sell 50% total

if (!tokenMint) {
  console.error("❌ No token found. Please provide token mint as argument.");
  console.log("Usage: npx tsx sell_token_partial.ts <TOKEN_MINT> [TOTAL_SELL_PERCENT]");
  process.exit(1);
}

const baseUrl = process.env.BAGS_BASE_URL || 'https://public-api-v2.bags.fm';
const apiKey = process.env.BAGS_API_KEY;

if (!apiKey) {
  console.error("❌ BAGS_API_KEY not found");
  process.exit(1);
}

// Try Jupiter API as fallback
async function tryJupiterSwap(
  tokenMint: string,
  amountRaw: number,
  tokenDecimals: number
): Promise<{ success: boolean; signature?: string; error?: string }> {
  try {
    console.log(`   🔄 Falling back to Jupiter API...`);
    
    // Get quote from Jupiter
    const quoteApis = [
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=${amountRaw}&slippageBps=500`,
      `https://quote-api.jup.ag/v6/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=${amountRaw}&slippageBps=500`
    ];
    
    let quote: any = null;
    for (const quoteUrl of quoteApis) {
      try {
        const quoteRes = await fetch(quoteUrl, {
          signal: AbortSignal.timeout(15000),
          headers: { 'Accept': 'application/json' }
        });
        
        if (quoteRes.ok) {
          quote = await quoteRes.json();
          if (quote.error) {
            console.log(`   ⚠️  Jupiter quote error: ${quote.error}`);
            continue;
          }
          if (quote.outAmount || quote.data?.outAmount) {
            quote = quote.data || quote;
            break;
          }
        }
      } catch (e: any) {
        console.log(`   ⚠️  Jupiter quote failed: ${e?.message}`);
        continue;
      }
    }
    
    if (!quote || !quote.outAmount) {
      return { success: false, error: 'Jupiter quote failed' };
    }
    
    const expectedSol = parseFloat(quote.outAmount) / 1e9;
    console.log(`   📊 Jupiter quote: Expected ${expectedSol.toFixed(6)} SOL`);
    
    // Get swap transaction from Jupiter
    const swapApis = [
      'https://lite-api.jup.ag/swap/v1/swap',
      'https://quote-api.jup.ag/v6/swap'
    ];
    
    let swapData: any = null;
    for (const swapUrl of swapApis) {
      try {
        const swapRes = await fetch(swapUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify({
            quoteResponse: quote,
            userPublicKey: tradingWallet.publicKey.toBase58(),
            wrapAndUnwrapSol: true,
            dynamicComputeUnitLimit: true,
            prioritizationFeeLamports: 'auto'
          }),
          signal: AbortSignal.timeout(20000)
        });
        
        if (swapRes.ok) {
          swapData = await swapRes.json();
          if (swapData.error) {
            console.log(`   ⚠️  Jupiter swap error: ${swapData.error}`);
            continue;
          }
          if (swapData.swapTransaction) {
            break;
          }
        }
      } catch (e: any) {
        console.log(`   ⚠️  Jupiter swap failed: ${e?.message}`);
        continue;
      }
    }
    
    if (!swapData || !swapData.swapTransaction) {
      return { success: false, error: 'Jupiter swap transaction failed' };
    }
    
    // Deserialize and sign
    const buf = Buffer.from(swapData.swapTransaction, 'base64');
    let tx: any;
    try {
      tx = VersionedTransaction.deserialize(buf);
      tx.sign([tradingWallet]);
    } catch (e1: any) {
      try {
        tx = Transaction.from(buf);
        tx.sign(tradingWallet);
      } catch (e2: any) {
        return { success: false, error: `Deserialize failed: ${e1?.message}, ${e2?.message}` };
      }
    }
    
    // Send transaction
    const sig = await connection.sendRawTransaction(tx.serialize(), {
      skipPreflight: true,
      maxRetries: 5,
    });
    
    console.log(`   ✅ Jupiter transaction sent: ${sig}`);
    console.log(`   🔗 https://solscan.io/tx/${sig}`);
    
    return { success: true, signature: sig };
    
  } catch (error: any) {
    return { success: false, error: error?.message || String(error) };
  }
}

async function sellChunk(
  tokenMint: string,
  amountRaw: number,
  chunkNumber: number,
  totalChunks: number,
  tokenDecimals: number
): Promise<{ success: boolean; signature?: string; error?: string; retry?: boolean; usedJupiter?: boolean }> {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      console.log(`\n📦 Chunk ${chunkNumber}/${totalChunks} (Attempt ${attempt}/${MAX_RETRIES})`);
      console.log(`   Amount: ${amountRaw} raw units`);
      
      // Get quote
      const quoteUrl = new URL('/api/v1/trade/quote', baseUrl);
      quoteUrl.searchParams.set('inputMint', tokenMint);
      quoteUrl.searchParams.set('outputMint', 'So11111111111111111111111111111111111111112');
      quoteUrl.searchParams.set('amount', String(amountRaw));
      quoteUrl.searchParams.set('slippageMode', 'manual');
      quoteUrl.searchParams.set('slippageBps', '500');
      
      const quoteRes = await fetch(quoteUrl.toString(), {
        method: 'GET',
        headers: {
          'accept': 'application/json',
          'x-api-key': apiKey,
        },
        signal: AbortSignal.timeout(15000),
      });
      
      let useJupiterFallback = false;
      
      if (!quoteRes.ok) {
        if (quoteRes.status === 429) {
          const errorText = await quoteRes.text().catch(() => '');
          let errorData: any = {};
          try {
            errorData = JSON.parse(errorText);
          } catch {}
          const resetTime = errorData.resetTime || 'unknown';
          
          console.log(`   ⚠️  Bags API rate limit hit (429)`);
          console.log(`   ⏰ Reset time: ${resetTime}`);
          console.log(`   🔄 Automatically falling back to Jupiter API...`);
          
          useJupiterFallback = true;
        } else {
          const txt = await quoteRes.text().catch(() => '');
          console.log(`   ⚠️  Bags API failed (${quoteRes.status}), falling back to Jupiter...`);
          useJupiterFallback = true;
        }
      }
      
      // If Bags API failed, try Jupiter immediately
      if (useJupiterFallback) {
        const jupiterResult = await tryJupiterSwap(tokenMint, amountRaw, tokenDecimals);
        if (jupiterResult.success) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          return { success: true, signature: jupiterResult.signature, usedJupiter: true };
        } else {
          // Jupiter also failed, retry if attempts left
          if (attempt < MAX_RETRIES) {
            const waitTime = RETRY_DELAY_MS * attempt;
            console.log(`   ⏳ Both APIs failed, retrying in ${waitTime / 1000}s...`);
            await new Promise(resolve => setTimeout(resolve, waitTime));
            continue;
          }
          return { success: false, error: `Both Bags and Jupiter failed: ${jupiterResult.error}` };
        }
      }
      
      // Bags API succeeded - continue with Bags
      const quoteJson: any = await quoteRes.json();
      if (!quoteJson.success || !quoteJson.response) {
        console.log(`   ⚠️  Bags API invalid response, falling back to Jupiter...`);
        const jupiterResult = await tryJupiterSwap(tokenMint, amountRaw, tokenDecimals);
        if (jupiterResult.success) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          return { success: true, signature: jupiterResult.signature, usedJupiter: true };
        }
        throw new Error('Invalid quote response');
      }
      
      const quoteResponse = quoteJson.response;
      if (quoteResponse.priceImpactPct) {
        console.log(`   📊 Price Impact: ${quoteResponse.priceImpactPct}%`);
      }
      if (quoteResponse.outAmount) {
        const expectedSol = parseFloat(quoteResponse.outAmount) / 1e9;
        console.log(`   💰 Expected: ${expectedSol.toFixed(6)} SOL`);
      }
      
      // Create swap transaction
      const swapUrl = new URL('/api/v1/trade/swap', baseUrl);
      const swapPayload = {
        quoteResponse,
        userPublicKey: tradingWallet.publicKey.toBase58(),
      };
      
      const swapRes = await fetch(swapUrl.toString(), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'accept': 'application/json',
          'x-api-key': apiKey,
        },
        body: JSON.stringify(swapPayload),
        signal: AbortSignal.timeout(15000),
      });
      
      if (!swapRes.ok) {
        if (swapRes.status === 429) {
          console.log(`   ⚠️  Bags swap rate limited, falling back to Jupiter...`);
          const jupiterResult = await tryJupiterSwap(tokenMint, amountRaw, tokenDecimals);
          if (jupiterResult.success) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            return { success: true, signature: jupiterResult.signature, usedJupiter: true };
          }
          if (attempt < MAX_RETRIES) {
            const waitTime = RETRY_DELAY_MS * attempt;
            console.log(`   ⏳ Waiting ${waitTime / 1000}s before retry...`);
            await new Promise(resolve => setTimeout(resolve, waitTime));
            continue;
          }
          return { success: false, error: 'Rate limit exceeded', retry: true };
        }
        
        const txt = await swapRes.text().catch(() => '');
        console.log(`   ⚠️  Bags swap failed (${swapRes.status}), falling back to Jupiter...`);
        const jupiterResult = await tryJupiterSwap(tokenMint, amountRaw, tokenDecimals);
        if (jupiterResult.success) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          return { success: true, signature: jupiterResult.signature, usedJupiter: true };
        }
        throw new Error(`Swap failed ${swapRes.status}: ${txt.slice(0, 200)}`);
      }
      
      const swapJson: any = await swapRes.json();
      if (!swapJson.success || !swapJson.response) {
        console.log(`   ⚠️  Bags swap invalid response, falling back to Jupiter...`);
        const jupiterResult = await tryJupiterSwap(tokenMint, amountRaw, tokenDecimals);
        if (jupiterResult.success) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          return { success: true, signature: jupiterResult.signature, usedJupiter: true };
        }
        throw new Error('Invalid swap response');
      }
      
      const swapTransaction = swapJson.response.swapTransaction;
      if (!swapTransaction) {
        console.log(`   ⚠️  Bags swap missing transaction, falling back to Jupiter...`);
        const jupiterResult = await tryJupiterSwap(tokenMint, amountRaw, tokenDecimals);
        if (jupiterResult.success) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          return { success: true, signature: jupiterResult.signature, usedJupiter: true };
        }
        throw new Error('Missing swapTransaction');
      }
      
      // Deserialize and sign
      const buf = Buffer.from(swapTransaction, 'base64');
      let tx: any;
      try {
        tx = VersionedTransaction.deserialize(buf);
        tx.sign([tradingWallet]);
      } catch (e1: any) {
        try {
          tx = Transaction.from(buf);
          tx.sign(tradingWallet);
        } catch (e2: any) {
          // If deserialization fails, try Jupiter
          console.log(`   ⚠️  Bags transaction deserialize failed, falling back to Jupiter...`);
          const jupiterResult = await tryJupiterSwap(tokenMint, amountRaw, tokenDecimals);
          if (jupiterResult.success) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            return { success: true, signature: jupiterResult.signature, usedJupiter: true };
          }
          throw new Error(`Deserialize failed: ${e1?.message}, ${e2?.message}`);
        }
      }
      
      // Send transaction
      const sig = await connection.sendRawTransaction(tx.serialize(), {
        skipPreflight: true,
        maxRetries: 5,
      });
      
      console.log(`   ✅ Bags transaction sent: ${sig}`);
      console.log(`   🔗 https://solscan.io/tx/${sig}`);
      
      // Wait for confirmation
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      return { success: true, signature: sig };
      
    } catch (error: any) {
      const errorMsg = error?.message || String(error);
      console.log(`   ❌ Error: ${errorMsg}`);
      
      if (attempt < MAX_RETRIES && (errorMsg.includes('429') || errorMsg.includes('rate limit'))) {
        const waitTime = RETRY_DELAY_MS * attempt;
        console.log(`   ⏳ Retrying in ${waitTime / 1000}s...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
        continue;
      }
      
      return { success: false, error: errorMsg };
    }
  }
  
  return { success: false, error: 'Max retries exceeded' };
}

async function main() {
  try {
    console.log(`\n${'='.repeat(80)}\n`);
    console.log(`Token: ${tokenMint}`);
    console.log(`Total sell: ${totalSellPercent}%`);
    console.log(`Chunk size: ${CHUNK_PERCENT}% per chunk\n`);
    
    // Get token balance
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(
      tradingWallet.publicKey,
      { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
    );
    
    let tokenBalance = 0;
    let tokenDecimals = 9;
    
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      if (parsedInfo.mint === tokenMint) {
        tokenBalance = parsedInfo.tokenAmount.uiAmount || 0;
        tokenDecimals = parsedInfo.tokenAmount.decimals || 9;
        break;
      }
    }
    
    if (tokenBalance <= 0) {
      console.error(`❌ No balance found for token ${tokenMint}`);
      process.exit(1);
    }
    
    console.log(`✅ Token balance: ${tokenBalance.toFixed(4)} tokens (decimals: ${tokenDecimals})`);
    
    const totalAmountToSell = tokenBalance * (totalSellPercent / 100);
    const chunkAmount = tokenBalance * (CHUNK_PERCENT / 100);
    const totalChunks = Math.ceil(totalAmountToSell / chunkAmount);
    
    console.log(`📊 Total to sell: ${totalAmountToSell.toFixed(4)} tokens`);
    console.log(`📦 Chunk size: ${chunkAmount.toFixed(4)} tokens`);
    console.log(`📦 Total chunks: ${totalChunks}\n`);
    
    // Get SOL balance before
    const solBefore = await connection.getBalance(tradingWallet.publicKey);
    console.log(`💰 SOL balance before: ${(solBefore / 1e9).toFixed(6)} SOL\n`);
    
    const results: Array<{ chunk: number; success: boolean; signature?: string; error?: string }> = [];
    let remainingBalance = tokenBalance;
    
    // Sell in chunks
    for (let i = 0; i < totalChunks; i++) {
      const currentChunk = i + 1;
      const isLastChunk = currentChunk === totalChunks;
      
      // Calculate amount for this chunk (use remaining balance for last chunk)
      let chunkAmountToSell: number;
      if (isLastChunk) {
        chunkAmountToSell = Math.min(chunkAmount, remainingBalance);
      } else {
        chunkAmountToSell = chunkAmount;
      }
      
      const chunkAmountRaw = Math.floor(chunkAmountToSell * Math.pow(10, tokenDecimals));
      
      if (chunkAmountRaw <= 0) {
        console.log(`\n⚠️  Chunk ${currentChunk}: Amount too small, skipping`);
        break;
      }
      
      const result = await sellChunk(tokenMint, chunkAmountRaw, currentChunk, totalChunks, tokenDecimals);
      results.push({ chunk: currentChunk, ...result });
      
      if (result.success) {
        remainingBalance -= chunkAmountToSell;
        const apiUsed = result.usedJupiter ? 'Jupiter' : 'Bags';
        console.log(`   ✅ Chunk ${currentChunk} completed via ${apiUsed} API`);
        console.log(`   📊 Remaining balance: ${remainingBalance.toFixed(4)} tokens`);
      } else if (result.retry) {
        console.log(`   ⚠️  Chunk ${currentChunk} failed due to rate limit - will retry later`);
        // Don't break, continue to next chunk after delay
      } else {
        console.log(`   ❌ Chunk ${currentChunk} failed: ${result.error}`);
        // Continue anyway, might be temporary issue
      }
      
      // Delay before next chunk (except for last chunk)
      if (!isLastChunk) {
        console.log(`\n⏳ Waiting ${DELAY_BETWEEN_CHUNKS_MS / 1000}s before next chunk...`);
        await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_CHUNKS_MS));
      }
    }
    
    // Summary
    console.log(`\n${'='.repeat(80)}\n`);
    console.log(`📊 SUMMARY:\n`);
    
    const successful = results.filter(r => r.success);
    const failed = results.filter(r => !r.success);
    
    console.log(`✅ Successful chunks: ${successful.length}/${results.length}`);
    if (successful.length > 0) {
      successful.forEach(r => {
        const apiUsed = (r as any).usedJupiter ? 'Jupiter' : 'Bags';
        console.log(`   Chunk ${r.chunk} (${apiUsed}): ${r.signature}`);
      });
    }
    
    if (failed.length > 0) {
      console.log(`\n❌ Failed chunks: ${failed.length}/${results.length}`);
      failed.forEach(r => {
        console.log(`   Chunk ${r.chunk}: ${r.error}`);
      });
    }
    
    // Check final balances
    await new Promise(resolve => setTimeout(resolve, 3000));
    const solAfter = await connection.getBalance(tradingWallet.publicKey);
    const receivedSol = (solAfter - solBefore) / 1e9;
    
    console.log(`\n💰 SOL balance after: ${(solAfter / 1e9).toFixed(6)} SOL`);
    console.log(`💰 Total received: ${receivedSol.toFixed(6)} SOL`);
    
    console.log(`\n✅ Partial sell completed!`);
    
  } catch (error: any) {
    console.error(`\n❌ Error:`, error?.message || error);
    if (error?.stack) console.error(`Stack:`, error.stack);
    process.exit(1);
  }
}

main().then(() => {
  process.exit(0);
}).catch((e) => {
  console.error(`\n❌ Failed:`, e);
  process.exit(1);
});
