import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, 'all-dex.env') });

const RPC_CONNECTION = process.env.RPC_CONNECTION || 'https://api.mainnet-beta.solana.com';
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY || '';

if (!TRADING_PRIVATE_KEY) {
  console.error('❌ TRADING_PRIVATE_KEY not found');
  process.exit(1);
}

const connection = new Connection(RPC_CONNECTION);
const secretKey = bs58.decode(TRADING_PRIVATE_KEY);
const wallet = Keypair.fromSecretKey(secretKey);

const ZAMA_MINT = '5P1rduzUtqN1bhfsyhkdUfbCh2V4HsJ1rwUvpJKQJ6xf';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

async function calculateZamaPnL() {
  try {
    console.log(`📊 ===== ZAMA TOKEN PnL ANALYSIS =====\n`);
    console.log(`Wallet: ${wallet.publicKey.toBase58()}\n`);
    
    // Get token balance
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
    
    // Entry price from wallet report (estimated)
    // From wallet_token_report.json: solValue: 0.04945276773688754 for 12632.054571 tokens
    const estimatedEntryPriceSol = 0.04945276773688754 / 12632.054571; // ~0.0000039149 SOL/token
    
    // Get current price
    const amountToSell = zamaBalance * 0.5;
    const amountToSellRaw = Math.floor(amountToSell * Math.pow(10, zamaDecimals));
    
    let quote: any = null;
    const quoteApis = [
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${ZAMA_MINT}&outputMint=${SOL_MINT}&amount=${amountToSellRaw}&slippageBps=500`,
      `https://quote-api.jup.ag/v6/quote?inputMint=${ZAMA_MINT}&outputMint=${SOL_MINT}&amount=${amountToSellRaw}&slippageBps=500`
    ];
    
    for (const quoteUrl of quoteApis) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const quoteResponse = await fetch(quoteUrl, {
            signal: AbortSignal.timeout(15000),
            headers: { 'Accept': 'application/json' }
          });
          
          if (quoteResponse.ok) {
            quote = await quoteResponse.json();
            if (quote.error) {
              if (quote.error.includes('not tradable')) {
                console.log(`❌ Token is not tradable`);
                return;
              }
              quote = null;
              continue;
            }
            if (quote.data) quote = quote.data;
            if (quote.outAmount) break;
          }
        } catch (e: any) {
          if (attempt < 3) {
            await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
          }
        }
        if (quote && quote.outAmount) break;
      }
      if (quote && quote.outAmount) break;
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
    
    const entryPriceUsd = estimatedEntryPriceSol * solPriceUsd;
    const currentPriceUsd = currentPriceSol * solPriceUsd;
    
    console.log(`📥 Entry Price (estimated from wallet report):`);
    console.log(`   ${estimatedEntryPriceSol.toFixed(10)} SOL/token`);
    console.log(`   $${entryPriceUsd.toFixed(10)}/token\n`);
    
    console.log(`📈 Current Price:`);
    console.log(`   ${currentPriceSol.toFixed(10)} SOL/token`);
    console.log(`   $${currentPriceUsd.toFixed(10)}/token\n`);
    
    // Calculate PnL for total balance
    const entryValueSol = zamaBalance * estimatedEntryPriceSol;
    const currentValueSol = zamaBalance * currentPriceSol;
    const pnlSol = currentValueSol - entryValueSol;
    const pnlPercent = estimatedEntryPriceSol > 0 ? ((currentPriceSol - estimatedEntryPriceSol) / estimatedEntryPriceSol) * 100 : 0;
    
    console.log(`📊 ===== TOTAL POSITION PnL =====`);
    console.log(`Entry Value: ${entryValueSol.toFixed(6)} SOL ($${(entryValueSol * solPriceUsd).toFixed(2)})`);
    console.log(`Current Value: ${currentValueSol.toFixed(6)} SOL ($${(currentValueSol * solPriceUsd).toFixed(2)})`);
    console.log(`\n💰 Total PnL: ${pnlSol >= 0 ? '+' : ''}${pnlSol.toFixed(6)} SOL (${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%)`);
    
    if (pnlSol > 0) {
      console.log(`\n✅ LÃI: ${pnlSol.toFixed(6)} SOL (${pnlPercent.toFixed(2)}%)`);
    } else if (pnlSol < 0) {
      console.log(`\n❌ LỖ: ${Math.abs(pnlSol).toFixed(6)} SOL (${Math.abs(pnlPercent).toFixed(2)}%)`);
    } else {
      console.log(`\n⚖️  HÒA VỐN`);
    }
    
    // Calculate for 50% sell
    const sell50EntryValueSol = amountToSell * estimatedEntryPriceSol;
    const sell50ValueSol = amountToSell * currentPriceSol;
    const sell50PnLSol = sell50ValueSol - sell50EntryValueSol;
    const sell50PnLPercent = pnlPercent; // Same percentage
    
    console.log(`\n📊 ===== SELL 50% ANALYSIS =====`);
    console.log(`Amount to sell: ${amountToSell.toLocaleString(undefined, { maximumFractionDigits: 4 })} tokens`);
    console.log(`Entry Value (50%): ${sell50EntryValueSol.toFixed(6)} SOL ($${(sell50EntryValueSol * solPriceUsd).toFixed(2)})`);
    console.log(`Sell Value (50%): ${sell50ValueSol.toFixed(6)} SOL ($${(sell50ValueSol * solPriceUsd).toFixed(2)})`);
    console.log(`\n💰 PnL if sell 50% now: ${sell50PnLSol >= 0 ? '+' : ''}${sell50PnLSol.toFixed(6)} SOL (${sell50PnLPercent >= 0 ? '+' : ''}${sell50PnLPercent.toFixed(2)}%)`);
    
    if (sell50PnLSol > 0) {
      console.log(`\n✅ Nếu bán 50% bây giờ: LÃI ${sell50PnLSol.toFixed(6)} SOL (${sell50PnLPercent.toFixed(2)}%)`);
    } else if (sell50PnLSol < 0) {
      console.log(`\n❌ Nếu bán 50% bây giờ: LỖ ${Math.abs(sell50PnLSol).toFixed(6)} SOL (${Math.abs(sell50PnLPercent).toFixed(2)}%)`);
    } else {
      console.log(`\n⚖️  Nếu bán 50% bây giờ: HÒA VỐN`);
    }
    
    console.log(`\n💡 Recommendation:`);
    if (pnlPercent < -50) {
      console.log(`   ⚠️  Token đang lỗ rất nhiều (${Math.abs(pnlPercent).toFixed(2)}%)`);
      console.log(`   💭 Cân nhắc: Bán để cắt lỗ hoặc giữ chờ phục hồi`);
    } else if (pnlPercent < 0) {
      console.log(`   ⚠️  Token đang lỗ (${Math.abs(pnlPercent).toFixed(2)}%)`);
      console.log(`   💭 Có thể bán một phần để giảm rủi ro`);
    } else if (pnlPercent > 0) {
      console.log(`   ✅ Token đang lãi (${pnlPercent.toFixed(2)}%)`);
      console.log(`   💭 Có thể bán một phần để chốt lời`);
    }
    
  } catch (error: any) {
    console.error('❌ Error:', error.message);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  }
}

calculateZamaPnL().then(() => {
  console.log('\n✅ Done!');
  process.exit(0);
}).catch((e) => {
  console.error('❌ Fatal error:', e);
  process.exit(1);
});
