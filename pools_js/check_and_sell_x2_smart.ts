import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";
import { Connection, PublicKey, Keypair, VersionedTransaction, Transaction, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";
import { Telegraf } from "telegraf";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load env file first
dotenv.config({ 
  path: path.join(__dirname, 'all-dex.env'),
  override: true 
});
process.env.ENV_FILE = 'all-dex.env';

import { Config } from "./utils.js";

// Initialize connection with rate limiting
const solanaConnection = new Connection(Config.RPC_CONNECTION || clusterApiUrl("mainnet-beta"), {
  commitment: 'confirmed'
});

// Simple rate limiter
class RateLimiter {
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

const rpcLimiter = new RateLimiter(5); // 5 requests per second

// Initialize trading wallet
let tradingWallet: Keypair | null = null;
const tradingPrivateKey = process.env.TRADING_PRIVATE_KEY || Config.TRADING_PRIVATE_KEY;
if (tradingPrivateKey) {
  try {
    const secretKey = bs58.decode(tradingPrivateKey);
    tradingWallet = Keypair.fromSecretKey(secretKey);
    console.log(`✅ Trading wallet initialized: ${tradingWallet.publicKey.toBase58()}`);
  } catch (e: any) {
    console.error(`❌ Failed to initialize trading wallet:`, e.message);
    process.exit(1);
  }
} else {
  console.error(`❌ TRADING_PRIVATE_KEY not found`);
  process.exit(1);
}

// Initialize bot
const bot = new Telegraf(Config.BOT_TOKEN || '');

// Load wallet report to get current token values
function loadWalletReport() {
  try {
    const reportFile = path.join(__dirname, 'wallet_token_report.json');
    if (fs.existsSync(reportFile)) {
      const data = JSON.parse(fs.readFileSync(reportFile, 'utf-8'));
      return data;
    }
  } catch (e: any) {
    console.warn(`⚠️ Could not load wallet report: ${e.message}`);
  }
  return null;
}

// Get token price from Jupiter
async function getTokenPrice(mint: string): Promise<number | null> {
  try {
    const amountRaw = 1000000;
    const quoteResponse = await fetch(
      `https://quote-api.jup.ag/v6/quote?inputMint=${mint}&outputMint=So11111111111111111111111111111111111111112&amount=${amountRaw}&slippageBps=500`,
      { 
        signal: AbortSignal.timeout(15000), 
        headers: { 'Accept': 'application/json' } 
      }
    );
    
    if (quoteResponse.ok) {
      const quote = await quoteResponse.json();
      if (quote.outAmount) {
        const solReceived = parseFloat(quote.outAmount) / 1e9;
        return solReceived / (amountRaw / 1e6);
      }
    }
  } catch (e: any) {
    // Silent fail
  }
  return null;
}

// Get entry price from transaction history (simplified - only check recent transactions)
async function getEntryPriceFromTx(mint: string, maxTxs: number = 20): Promise<number | null> {
  try {
    const signatures = await rpcLimiter.run(() =>
      solanaConnection.getSignaturesForAddress(
        tradingWallet!.publicKey,
        { limit: maxTxs }
      )
    );
    
    for (const sigInfo of signatures) {
      try {
        await new Promise(resolve => setTimeout(resolve, 200)); // Rate limit
        
        const tx = await rpcLimiter.run(() =>
          solanaConnection.getParsedTransaction(sigInfo.signature, {
            maxSupportedTransactionVersion: 0
          })
        );
        
        if (!tx || !tx.meta || !tx.meta.postTokenBalances) continue;
        
        for (const postBalance of tx.meta.postTokenBalances) {
          if (postBalance.mint === mint && postBalance.uiTokenAmount.uiAmount > 0) {
            const preBalance = tx.meta.preTokenBalances?.find(
              (b: any) => b.mint === mint && b.owner === tradingWallet!.publicKey.toBase58()
            );
            
            const tokensReceived = postBalance.uiTokenAmount.uiAmount - (preBalance?.uiTokenAmount.uiAmount || 0);
            
            if (tokensReceived > 0) {
              const preSolBalance = tx.meta.preBalances[0] || 0;
              const postSolBalance = tx.meta.postBalances[0] || 0;
              const solSpent = (preSolBalance - postSolBalance) / 1e9;
              
              if (solSpent > 0 && tokensReceived > 0) {
                return solSpent / tokensReceived;
              }
            }
          }
        }
      } catch (e: any) {
        continue;
      }
    }
  } catch (e: any) {
    // Silent fail
  }
  return null;
}

// Execute sell 100%
async function executeSell(tokenMint: string, symbol: string): Promise<boolean> {
  if (!tradingWallet) return false;
  
  try {
    console.log(`💰 Selling 100% of ${symbol}...`);
    
    const tokenAccounts = await rpcLimiter.run(() =>
      solanaConnection.getParsedTokenAccountsByOwner(
        tradingWallet!.publicKey,
        { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
      )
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
    
    if (tokenBalance <= 0) return false;
    
    const amountToSellRaw = Math.floor(tokenBalance * Math.pow(10, tokenDecimals));
    
    // Get quote
    let quote: any = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const quoteResponse = await fetch(
          `https://quote-api.jup.ag/v6/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=${amountToSellRaw}&slippageBps=500`,
          { signal: AbortSignal.timeout(30000), headers: { 'Accept': 'application/json' } }
        );
        if (quoteResponse.ok) {
          quote = await quoteResponse.json();
          if (quote.error && (quote.error.includes('not tradable') || quote.error.includes('TOKEN_NOT_TRADABLE'))) {
            console.warn(`   ❌ Token not tradable`);
            return false;
          }
          if (quote.outAmount) break;
        }
      } catch (e: any) {
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
      }
    }
    
    if (!quote || !quote.outAmount) return false;
    
    // Get swap transaction
    let swapData: any = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const swapResponse = await fetch('https://quote-api.jup.ag/v6/swap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({
            quoteResponse: quote,
            userPublicKey: tradingWallet.publicKey.toBase58(),
            wrapAndUnwrapSol: true,
            dynamicComputeUnitLimit: true,
            prioritizationFeeLamports: 'auto'
          }),
          signal: AbortSignal.timeout(30000)
        });
        if (swapResponse.ok) {
          swapData = await swapResponse.json();
          if (swapData.swapTransaction) break;
        }
      } catch (e: any) {
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
      }
    }
    
    if (!swapData || !swapData.swapTransaction) return false;
    
    // Sign and send
    const swapTransactionBuf = Buffer.from(swapData.swapTransaction, 'base64');
    let transaction: Transaction | VersionedTransaction;
    try {
      transaction = VersionedTransaction.deserialize(swapTransactionBuf);
      transaction.sign([tradingWallet]);
    } catch (e) {
      transaction = Transaction.from(swapTransactionBuf);
      transaction.sign(tradingWallet);
    }
    
    const signature = await rpcLimiter.run(() =>
      solanaConnection.sendRawTransaction(
        transaction instanceof VersionedTransaction ? transaction.serialize() : transaction.serialize(),
        { skipPreflight: true, maxRetries: 5, preflightCommitment: 'confirmed' }
      )
    );
    
    console.log(`   📤 Transaction: ${signature}`);
    
    // Wait for confirmation
    for (let i = 0; i < 10; i++) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      const status = await rpcLimiter.run(() => solanaConnection.getSignatureStatus(signature));
      if (status?.value?.err) {
        console.error(`   ❌ Transaction failed`);
        return false;
      }
      if (status?.value?.confirmationStatus === 'confirmed' || status?.value?.confirmationStatus === 'finalized') {
        console.log(`   ✅ Sold successfully!`);
        return true;
      }
    }
    
    console.warn(`   ⚠️ Confirmation timeout`);
    return false;
  } catch (error: any) {
    console.error(`   ❌ Error: ${error.message}`);
    return false;
  }
}

// Main function
async function checkAndSellX2() {
  console.log(`\n🔍 ===== CHECKING TOKENS FOR X2 PROFIT =====\n`);
  
  const walletReport = loadWalletReport();
  if (!walletReport) {
    console.log(`⚠️  Wallet report not found. Please run the bot first to generate wallet_token_report.json`);
    return;
  }
  
  const SOL_MINT = 'So11111111111111111111111111111111111111112';
  const tokens = walletReport.tokens || [];
  
  console.log(`📊 Found ${tokens.length} tokens in wallet report\n`);
  console.log(`⚠️  This will check entry price from transaction history (may take a while)...\n`);
  
  const tokensToCheck: Array<{
    mint: string;
    symbol: string;
    balance: number;
    currentPrice: number;
    entryPrice: number;
    pnlPercent: number;
  }> = [];
  
  // Get SOL price
  const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
  const solPriceData = await solPriceResponse.json();
  const solPriceUsd = solPriceData.solana?.usd || 0;
  
  // Check each token (only significant ones)
  for (const token of tokens) {
    if (token.mint === SOL_MINT || !token.solValue || token.solValue < 0.01) continue;
    
    try {
      console.log(`🔍 Checking ${token.symbol || token.mint.slice(0, 8)}...`);
      
      // Get current price
      const currentPrice = await getTokenPrice(token.mint);
      if (!currentPrice || currentPrice <= 0) {
        console.log(`   ⚠️  Could not get current price\n`);
        continue;
      }
      
      // Get entry price from transaction history
      console.log(`   🔍 Finding entry price from transaction history...`);
      const entryPrice = await getEntryPriceFromTx(token.mint, 30);
      
      if (!entryPrice || entryPrice <= 0) {
        console.log(`   ⚠️  Could not find entry price\n`);
        continue;
      }
      
      const pnlPercent = entryPrice > 0 ? ((currentPrice - entryPrice) / entryPrice) * 100 : 0;
      
      console.log(`   Entry: ${entryPrice.toFixed(10)} SOL/token`);
      console.log(`   Current: ${currentPrice.toFixed(10)} SOL/token`);
      console.log(`   PnL: ${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%\n`);
      
      if (pnlPercent >= 100) {
        tokensToCheck.push({
          mint: token.mint,
          symbol: token.symbol || token.mint.slice(0, 8) + '...',
          balance: token.balance,
          currentPrice,
          entryPrice,
          pnlPercent
        });
        console.log(`   ✅ ${pnlPercent.toFixed(2)}% profit (>= 2x) - WILL SELL\n`);
      } else {
        console.log(`   ⏸️  ${pnlPercent.toFixed(2)}% profit (< 2x) - keeping\n`);
      }
      
      await new Promise(resolve => setTimeout(resolve, 500)); // Rate limit
    } catch (e: any) {
      console.error(`   ❌ Error: ${e.message}\n`);
    }
  }
  
  if (tokensToCheck.length === 0) {
    console.log(`\n✅ No tokens found with >= 2x profit.\n`);
    return;
  }
  
  console.log(`\n💰 ===== SELLING ${tokensToCheck.length} TOKENS =====\n`);
  
  const dashboardChannelId = Config.DASHBOARD_CHANNEL_ID || '-1003502670290';
  let soldCount = 0;
  
  for (const token of tokensToCheck) {
    const sold = await executeSell(token.mint, token.symbol);
    if (sold) {
      soldCount++;
      
      const amountSOLReceived = token.balance * token.currentPrice;
      const profitSOL = amountSOLReceived - (token.balance * token.entryPrice);
      
      let msg = `💰 <b>Auto-Sell Executed (X2 Check)</b>\n\n` +
        `🔹 <b>Token</b>: ${token.symbol}\n` +
        `📊 <b>Mint</b>: <code>${token.mint}</code>\n\n` +
        `📈 <b>Profit</b>: ${token.pnlPercent >= 0 ? '+' : ''}${token.pnlPercent.toFixed(2)}% (${(token.pnlPercent / 100).toFixed(2)}x)\n` +
        `💵 <b>Profit</b>: ${profitSOL >= 0 ? '+' : ''}${profitSOL.toFixed(6)} SOL ($${(profitSOL * solPriceUsd).toFixed(2)})\n\n` +
        `💸 <b>Action</b>: Sold 100% of position\n` +
        `📦 <b>Amount Sold</b>: ${token.balance.toFixed(4)} tokens\n` +
        `💰 <b>SOL Received</b>: ~${amountSOLReceived.toFixed(6)} SOL\n\n` +
        `🕐 Time: ${new Date().toLocaleString('en-US', { timeZone: 'UTC' })} UTC\n` +
        `🔗 <a href="https://solscan.io/token/${token.mint}">View Token</a> | ` +
        `<a href="https://solscan.io/account/${tradingWallet!.publicKey.toBase58()}">View Wallet</a>`;
      
      try {
        await bot.telegram.sendMessage(dashboardChannelId, msg, { parse_mode: 'HTML' });
      } catch (e: any) {
        console.warn(`   ⚠️ Failed to send notification`);
      }
      
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
  
  console.log(`\n✅ ===== SUMMARY =====`);
  console.log(`✅ Sold: ${soldCount}/${tokensToCheck.length} tokens\n`);
}

checkAndSellX2().then(() => {
  process.exit(0);
}).catch((e) => {
  console.error('❌ Fatal error:', e);
  process.exit(1);
});
