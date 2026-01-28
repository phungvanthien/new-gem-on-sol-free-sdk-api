import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";
import { Connection, PublicKey, Keypair, VersionedTransaction, Transaction, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";
import { Telegraf } from "telegraf";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load env file first (before importing Config)
dotenv.config({ 
  path: path.join(__dirname, 'all-dex.env'),
  override: true 
});

// Set ENV_FILE so utils.js uses the correct file
process.env.ENV_FILE = 'all-dex.env';

import { Config } from "./utils.js";

// Initialize connection
const solanaConnection = new Connection(Config.RPC_CONNECTION || clusterApiUrl("mainnet-beta"), {
  commitment: 'confirmed'
});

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
  console.error(`❌ TRADING_PRIVATE_KEY not found in env`);
  console.error(`   Checked process.env.TRADING_PRIVATE_KEY: ${!!process.env.TRADING_PRIVATE_KEY}`);
  console.error(`   Checked Config.TRADING_PRIVATE_KEY: ${!!Config.TRADING_PRIVATE_KEY}`);
  process.exit(1);
}

// Initialize bot
const bot = new Telegraf(Config.BOT_TOKEN || '');

// Load activePositions from pools_data.json or create a way to track entry prices
// For now, we'll try to get entry price from transaction history or use a fallback
const POOLS_DATA_FILE = path.join(__dirname, 'pools_data.json');
const activePositions = new Map<string, { tokenMint: string; amountSOL: number; entryPrice: number; poolAddress?: string }>();

// Try to load positions from a saved file (if exists)
function loadPositions() {
  try {
    const positionsFile = path.join(__dirname, 'active_positions.json');
    if (fs.existsSync(positionsFile)) {
      const data = JSON.parse(fs.readFileSync(positionsFile, 'utf-8'));
      Object.entries(data).forEach(([mint, pos]: [string, any]) => {
        activePositions.set(mint, pos);
      });
      console.log(`📂 Loaded ${activePositions.size} positions from ${positionsFile}`);
    } else {
      console.log(`⚠️  Positions file not found: ${positionsFile}`);
      console.log(`   Make sure the bot has run at least once to create this file.`);
    }
  } catch (e: any) {
    console.warn(`⚠️ Could not load positions file: ${e.message}`);
  }
}

// Get token price from Jupiter quote
async function getTokenPrice(mint: string): Promise<number | null> {
  try {
    const amountRaw = 1000000; // 1 token with 6 decimals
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
        return solReceived / (amountRaw / 1e6); // Price per token
      }
    }
  } catch (e: any) {
    console.warn(`⚠️ Failed to get price for ${mint}: ${e.message}`);
  }
  return null;
}

// Get token metadata
async function fetchTokenMetadata(mint: string): Promise<{ symbol: string; name: string } | null> {
  try {
    const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
    const mintPk = new PublicKey(mint);
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mintPk.toBuffer()],
      METADATA_PROGRAM_ID
    );
    const acct = await solanaConnection.getAccountInfo(pda, "confirmed");
    if (!acct?.data) return null;

    const buf = Buffer.from(acct.data);
    let i = 1 + 32 + 32; // Skip key, updateAuth, mint
    
    function readRustString(buf: Buffer, offset: number) {
      const len = buf.readUInt32LE(offset);
      const start = offset + 4;
      const end = start + len;
      return buf.slice(start, end).toString("utf8").replace(/\0/g, "").trim();
    }
    
    const name = readRustString(buf, i);
    i += 4 + name.length;
    const symbol = readRustString(buf, i);
    
    return { symbol, name };
  } catch (e: any) {
    return null;
  }
}

// Execute sell 100% of token
async function executeSell(tokenMint: string, symbol: string): Promise<boolean> {
  if (!tradingWallet) return false;
  
  try {
    console.log(`💰 Attempting to sell 100% of ${symbol} (${tokenMint})...`);
    
    // Get token balance
    const tokenAccounts = await solanaConnection.getParsedTokenAccountsByOwner(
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
      console.warn(`❌ No balance found for token ${symbol}`);
      return false;
    }
    
    const amountToSellRaw = Math.floor(tokenBalance * Math.pow(10, tokenDecimals));
    
    console.log(`📊 Token balance: ${tokenBalance.toFixed(4)}, Selling: ${tokenBalance.toFixed(4)} (100%)`);
    
    // Get swap quote from Jupiter
    let quote: any = null;
    
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const quoteResponse = await fetch(
          `https://quote-api.jup.ag/v6/quote?inputMint=${tokenMint}&outputMint=So11111111111111111111111111111111111111112&amount=${amountToSellRaw}&slippageBps=500`,
          {
            signal: AbortSignal.timeout(30000),
            headers: { 'Accept': 'application/json' }
          }
        );
        
        if (quoteResponse.ok) {
          quote = await quoteResponse.json();
          if (quote.error) {
            if (quote.error.includes('not tradable') || quote.error.includes('TOKEN_NOT_TRADABLE')) {
              console.warn(`❌ Token ${symbol} is not tradable on Jupiter`);
              return false;
            }
            quote = null;
            continue;
          }
          if (quote.outAmount) break;
        }
      } catch (e: any) {
        console.warn(`❌ Quote error (attempt ${attempt}/3):`, e.message);
      }
      
      if (quote && quote.outAmount) break;
      if (attempt < 3) {
        await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt - 1) * 1000));
      }
    }
    
    if (!quote || !quote.outAmount) {
      console.warn(`❌ Failed to get quote for selling ${symbol}`);
      return false;
    }
    
    // Get swap transaction
    let swapData: any = null;
    
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const swapResponse = await fetch('https://quote-api.jup.ag/v6/swap', {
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
          signal: AbortSignal.timeout(30000)
        });
        
        if (swapResponse.ok) {
          swapData = await swapResponse.json();
          if (swapData.error) {
            swapData = null;
            continue;
          }
          if (swapData.swapTransaction) break;
        }
      } catch (e: any) {
        console.warn(`❌ Swap transaction error (attempt ${attempt}/3):`, e.message);
      }
      
      if (swapData && swapData.swapTransaction) break;
      if (attempt < 3) {
        await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt - 1) * 1000));
      }
    }
    
    if (!swapData || !swapData.swapTransaction) {
      console.warn("❌ Failed to get swap transaction for sell");
      return false;
    }
    
    // Deserialize and sign transaction
    const swapTransactionBuf = Buffer.from(swapData.swapTransaction, 'base64');
    let transaction: Transaction | VersionedTransaction;
    
    try {
      transaction = VersionedTransaction.deserialize(swapTransactionBuf);
      transaction.sign([tradingWallet]);
    } catch (e) {
      transaction = Transaction.from(swapTransactionBuf);
      transaction.sign(tradingWallet);
    }
    
    // Send transaction
    const signature = await solanaConnection.sendRawTransaction(
      transaction instanceof VersionedTransaction 
        ? transaction.serialize() 
        : transaction.serialize(),
      {
        skipPreflight: true,
        maxRetries: 5,
        preflightCommitment: 'confirmed'
      }
    );
    
    console.log(`📤 Sell transaction sent: ${signature}`);
    
    // Wait for confirmation
    const maxRetries = 10;
    const retryDelay = 2000;
    let confirmed = false;
    
    for (let i = 0; i < maxRetries; i++) {
      try {
        const status = await solanaConnection.getSignatureStatus(signature);
        
        if (status?.value?.err) {
          console.error(`❌ Transaction failed: ${JSON.stringify(status.value.err)}`);
          return false;
        }
        
        if (status?.value?.confirmationStatus === 'confirmed' || status?.value?.confirmationStatus === 'finalized') {
          confirmed = true;
          break;
        }
        
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      } catch (e: any) {
        console.warn(`⚠️ Confirmation check error (attempt ${i + 1}/${maxRetries}):`, e.message);
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      }
    }
    
    if (!confirmed) {
      console.warn(`⚠️ Transaction confirmation timeout - might still succeed`);
      return false;
    }
    
    console.log(`✅ Sell executed successfully: ${signature}`);
    return true;
  } catch (error: any) {
    console.error(`❌ Error executing sell for ${symbol}:`, error.message);
    return false;
  }
}

// Main function to check and sell tokens
async function checkAndSellX2Tokens() {
  if (!tradingWallet) {
    console.error("❌ Trading wallet not initialized");
    return;
  }
  
  try {
    console.log(`\n🔍 ===== CHECKING ALL TOKENS FOR X2 PROFIT =====\n`);
    
    // Load positions if available
    loadPositions();
    
    // Get all token accounts
    const tokenAccounts = await solanaConnection.getParsedTokenAccountsByOwner(
      tradingWallet.publicKey,
      { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
    );
    
    const SOL_MINT = 'So11111111111111111111111111111111111111112';
    const tokensToCheck: Array<{
      mint: string;
      balance: number;
      entryPrice?: number;
    }> = [];
    
    // Get SOL price in USD
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    
    console.log(`📊 Found ${tokenAccounts.value.length} token accounts\n`);
    
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      const mint = parsedInfo.mint;
      const uiAmount = parsedInfo.tokenAmount.uiAmount;
      
      // Skip if balance is 0 or very small, or if it's SOL
      if (!uiAmount || uiAmount < 0.000001 || mint === SOL_MINT) continue;
      
      // Get entry price from activePositions (must be in file)
      const position = activePositions.get(mint);
      const entryPrice = position?.entryPrice;
      
      if (!entryPrice) {
        console.log(`   ⚠️  No entry price found for ${mint.slice(0, 8)}... - skipping (not in active_positions.json)`);
        console.log(`   💡 Tip: Make sure the bot has run at least once to create active_positions.json`);
        continue;
      }
      
      tokensToCheck.push({
        mint,
        balance: uiAmount,
        entryPrice
      });
    }
    
    console.log(`\n📋 Checking ${tokensToCheck.length} tokens with known entry prices...\n`);
    
    const tokensToSell: Array<{
      mint: string;
      symbol: string;
      balance: number;
      entryPrice: number;
      currentPrice: number;
      pnlPercent: number;
    }> = [];
    
    // Check each token
    for (const token of tokensToCheck) {
      try {
        // Get token metadata
        const metadata = await fetchTokenMetadata(token.mint);
        const symbol = metadata?.symbol || token.mint.slice(0, 8) + '...';
        
        console.log(`🔍 Checking ${symbol} (${token.mint.slice(0, 8)}...)...`);
        
        // Get current price
        const currentPrice = await getTokenPrice(token.mint);
        if (!currentPrice || currentPrice <= 0) {
          console.log(`   ⚠️  Could not get current price - skipping\n`);
          continue;
        }
        
        // Calculate PnL
        const entryPrice = token.entryPrice!;
        const pnlPercent = entryPrice > 0 ? ((currentPrice - entryPrice) / entryPrice) * 100 : 0;
        
        console.log(`   Entry: ${entryPrice.toFixed(10)} SOL/token`);
        console.log(`   Current: ${currentPrice.toFixed(10)} SOL/token`);
        console.log(`   PnL: ${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%\n`);
        
        // Check if >= 2x (100% profit)
        if (pnlPercent >= 100) {
          tokensToSell.push({
            mint: token.mint,
            symbol,
            balance: token.balance,
            entryPrice,
            currentPrice,
            pnlPercent
          });
          console.log(`   ✅ ${symbol} is ${pnlPercent.toFixed(2)}% profit (>= 2x) - WILL SELL\n`);
        } else {
          console.log(`   ⏸️  ${symbol} is ${pnlPercent.toFixed(2)}% profit (< 2x) - keeping\n`);
        }
        
        // Small delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 200));
      } catch (e: any) {
        console.error(`   ❌ Error checking ${token.mint}: ${e.message}\n`);
      }
    }
    
    if (tokensToSell.length === 0) {
      console.log(`\n✅ No tokens found with >= 2x profit. All tokens are below 2x or not in active positions.\n`);
      return;
    }
    
    console.log(`\n💰 ===== SELLING ${tokensToSell.length} TOKENS =====\n`);
    
    // Sell all tokens
    const dashboardChannelId = Config.DASHBOARD_CHANNEL_ID || '-1003502670290';
    let soldCount = 0;
    let failedCount = 0;
    
    for (const token of tokensToSell) {
      try {
        console.log(`\n💰 Selling ${token.symbol} (${token.pnlPercent.toFixed(2)}% profit)...`);
        
        const sold = await executeSell(token.mint, token.symbol);
        
        if (sold) {
          soldCount++;
          
          // Send notification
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
              `<a href="https://solscan.io/account/${tradingWallet.publicKey.toBase58()}">View Wallet</a>`;
          
          try {
            await bot.telegram.sendMessage(dashboardChannelId, msg, { parse_mode: 'HTML' });
            console.log(`✅ Notification sent to Dashboard channel`);
          } catch (e: any) {
            console.warn(`⚠️ Failed to send notification:`, e.message);
          }
          
          // Delay between sells
          await new Promise(resolve => setTimeout(resolve, 3000));
        } else {
          failedCount++;
          console.log(`❌ Failed to sell ${token.symbol}`);
        }
      } catch (e: any) {
        failedCount++;
        console.error(`❌ Error selling ${token.symbol}:`, e.message);
      }
    }
    
    console.log(`\n✅ ===== SUMMARY =====`);
    console.log(`✅ Sold: ${soldCount} tokens`);
    console.log(`❌ Failed: ${failedCount} tokens`);
    console.log(`\n✅ Done!\n`);
    
  } catch (error: any) {
    console.error(`❌ Error:`, error.message);
    if (error.stack) console.error(error.stack);
  }
}

// Run
checkAndSellX2Tokens().then(() => {
  process.exit(0);
}).catch((e) => {
  console.error('❌ Fatal error:', e);
  process.exit(1);
});
