import { Connection, PublicKey, Keypair, clusterApiUrl } from "@solana/web3.js";
import bs58 from "bs58";
import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, 'all-dex.env') });

const RPC_CONNECTION = process.env.RPC_CONNECTION || 'https://api.mainnet-beta.solana.com';
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY || '';

if (!TRADING_PRIVATE_KEY) {
  console.error('❌ TRADING_PRIVATE_KEY not found in all-dex.env');
  process.exit(1);
}

const connection = new Connection(RPC_CONNECTION);
const secretKey = bs58.decode(TRADING_PRIVATE_KEY);
const wallet = Keypair.fromSecretKey(secretKey);

const ZAMA_MINT = '5P1rduzUtqN1bhfsyhkdUfbCh2V4HsJ1rwUvpJKQJ6xf';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

// Load pools data to get entry price
function loadPoolsData() {
  const POOLS_DATA_FILE = path.join(__dirname, 'pools_data.json');
  const tokenPoolMap = new Map<string, string>();
  
  try {
    if (fs.existsSync(POOLS_DATA_FILE)) {
      const data = JSON.parse(fs.readFileSync(POOLS_DATA_FILE, 'utf-8'));
      if (data && typeof data === 'object') {
        Object.entries(data).forEach(([mint, poolAddress]) => {
          if (typeof poolAddress === 'string') {
            tokenPoolMap.set(mint, poolAddress);
          }
        });
      }
    }
  } catch (e: any) {
    console.warn(`⚠️ Failed to load pools data: ${e.message}`);
  }
  
  return tokenPoolMap;
}

async function checkZamaPnL() {
  try {
    console.log(`🔍 Checking ZAMA entry price and PnL...\n`);
    console.log(`Wallet: ${wallet.publicKey.toBase58()}\n`);
    
    // Load pools data
    const tokenPoolMap = loadPoolsData();
    
    // Get all token accounts
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(
      wallet.publicKey,
      { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
    );
    
    let zamaBalance = 0;
    let zamaDecimals = 6;
    
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      if (parsedInfo.mint === ZAMA_MINT) {
        zamaBalance = parsedInfo.tokenAmount.uiAmount || 0;
        zamaDecimals = parsedInfo.tokenAmount.decimals || 6;
        break;
      }
    }
    
    if (zamaBalance <= 0) {
      console.log(`❌ No ZAMA token found in wallet`);
      return;
    }
    
    console.log(`✅ ZAMA Balance: ${zamaBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })} tokens\n`);
    
    // Get current price (SOL per token)
    const amountToSell = zamaBalance * 0.5;
    const amountToSellRaw = Math.floor(amountToSell * Math.pow(10, zamaDecimals));
    
    // Get quote from Jupiter to get current price
    const quoteApis = [
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${ZAMA_MINT}&outputMint=${SOL_MINT}&amount=${amountToSellRaw}&slippageBps=500`,
      `https://quote-api.jup.ag/v6/quote?inputMint=${ZAMA_MINT}&outputMint=${SOL_MINT}&amount=${amountToSellRaw}&slippageBps=500`
    ];
    
    let quote: any = null;
    
    for (const quoteUrl of quoteApis) {
      try {
        const quoteResponse = await fetch(quoteUrl, {
          signal: AbortSignal.timeout(10000),
          headers: { 'Accept': 'application/json' }
        });
        
        if (quoteResponse.ok) {
          quote = await quoteResponse.json();
          if (quote.error) continue;
          if (quote.data) quote = quote.data;
          if (quote.outAmount) break;
        }
      } catch (e: any) {
        // Continue
      }
    }
    
    if (!quote || !quote.outAmount) {
      console.log(`❌ Failed to get current price from Jupiter`);
      return;
    }
    
    const solReceived = parseFloat(quote.outAmount) / 1e9;
    const currentPriceSol = solReceived / amountToSell; // SOL per token
    
    // Get SOL price in USD
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    const currentPriceUsd = currentPriceSol * solPriceUsd;
    
    console.log(`📊 Current Price:`);
    console.log(`   ${currentPriceSol.toFixed(8)} SOL/token`);
    console.log(`   $${currentPriceUsd.toFixed(8)}/token\n`);
    
    // Calculate current value
    const totalValueSol = zamaBalance * currentPriceSol;
    const totalValueUsd = totalValueSol * solPriceUsd;
    
    console.log(`💰 Current Value:`);
    console.log(`   Total: ${totalValueSol.toFixed(6)} SOL ($${totalValueUsd.toFixed(2)})`);
    console.log(`   50% to sell: ${solReceived.toFixed(6)} SOL ($${(solReceived * solPriceUsd).toFixed(2)})\n`);
    
    // Try to find entry price from transaction history
    console.log(`🔍 Checking transaction history to find entry price...`);
    
    // Get recent transactions for this wallet
    try {
      const signatures = await connection.getSignaturesForAddress(wallet.publicKey, { limit: 50 });
      let foundBuyTx = false;
      
      for (const sigInfo of signatures) {
        try {
          const tx = await connection.getParsedTransaction(sigInfo.signature, { maxSupportedTransactionVersion: 0 });
          if (!tx) continue;
          
          // Check if this transaction involved buying ZAMA
          const postBalances = tx.meta?.postTokenBalances || [];
          const preBalances = tx.meta?.preTokenBalances || [];
          
          // Look for ZAMA token in post balances
          const zamaPost = postBalances.find((b: any) => b?.mint === ZAMA_MINT);
          const zamaPre = preBalances.find((b: any) => b?.mint === ZAMA_MINT);
          
          if (zamaPost && (!zamaPre || (zamaPre.uiTokenAmount.uiAmount || 0) < (zamaPost.uiTokenAmount.uiAmount || 0))) {
            // This might be a buy transaction
            // Calculate entry price from SOL spent
            const solSpent = (tx.meta?.preBalances?.[0] || 0) - (tx.meta?.postBalances?.[0] || 0);
            const tokensReceived = (zamaPost.uiTokenAmount.uiAmount || 0) - (zamaPre?.uiTokenAmount.uiAmount || 0);
            
            if (tokensReceived > 0 && solSpent > 0) {
              const entryPriceSol = (solSpent / 1e9) / tokensReceived;
              const entryPriceUsd = entryPriceSol * solPriceUsd;
              
              console.log(`\n✅ Found entry price from transaction history!`);
              console.log(`📥 Entry Price: ${entryPriceSol.toFixed(8)} SOL/token ($${entryPriceUsd.toFixed(8)})`);
              console.log(`📅 Transaction: ${sigInfo.signature}`);
              console.log(`   Date: ${new Date(sigInfo.blockTime! * 1000).toLocaleString()}\n`);
              
              // Calculate PnL
              const entryValueSol = zamaBalance * entryPriceSol;
              const currentValueSol = zamaBalance * currentPriceSol;
              const pnlSol = currentValueSol - entryValueSol;
              const pnlPercent = entryPriceSol > 0 ? ((currentPriceSol - entryPriceSol) / entryPriceSol) * 100 : 0;
              
              console.log(`📊 ===== PnL ANALYSIS =====`);
              console.log(`Entry Value: ${entryValueSol.toFixed(6)} SOL`);
              console.log(`Current Value: ${currentValueSol.toFixed(6)} SOL`);
              console.log(`\n💰 PnL: ${pnlSol >= 0 ? '+' : ''}${pnlSol.toFixed(6)} SOL (${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%)`);
              
              if (pnlSol > 0) {
                console.log(`\n✅ LÃI: ${pnlSol.toFixed(6)} SOL (${pnlPercent.toFixed(2)}%)`);
              } else if (pnlSol < 0) {
                console.log(`\n❌ LỖ: ${Math.abs(pnlSol).toFixed(6)} SOL (${Math.abs(pnlPercent).toFixed(2)}%)`);
              } else {
                console.log(`\n⚖️  HÒA VỐN`);
              }
              
              // Calculate for 50% sell
              const sell50ValueSol = amountToSell * currentPriceSol;
              const sell50EntryValueSol = amountToSell * entryPriceSol;
              const sell50PnLSol = sell50ValueSol - sell50EntryValueSol;
              
              console.log(`\n📊 If sell 50% (${amountToSell.toLocaleString(undefined, { maximumFractionDigits: 4 })} tokens):`);
              console.log(`   Entry Value: ${sell50EntryValueSol.toFixed(6)} SOL`);
              console.log(`   Sell Value: ${sell50ValueSol.toFixed(6)} SOL`);
              console.log(`   PnL: ${sell50PnLSol >= 0 ? '+' : ''}${sell50PnLSol.toFixed(6)} SOL`);
              
              foundBuyTx = true;
              break;
            }
          }
        } catch (e) {
          // Continue to next transaction
        }
      }
      
      if (!foundBuyTx) {
        console.log(`⚠️  Could not find buy transaction in recent history`);
        console.log(`\n💡 Please provide entry price manually to calculate PnL`);
      }
    } catch (e: any) {
      console.log(`⚠️  Error checking transaction history: ${e.message}`);
    }
    
  } catch (error: any) {
    console.error('❌ Error:', error.message);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  }
}

checkZamaPnL().then(() => {
  console.log('\n✅ Done!');
  process.exit(0);
}).catch((e) => {
  console.error('❌ Fatal error:', e);
  process.exit(1);
});
