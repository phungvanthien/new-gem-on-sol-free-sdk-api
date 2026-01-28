import { Connection, PublicKey, Keypair, clusterApiUrl } from "@solana/web3.js";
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
  console.error('❌ TRADING_PRIVATE_KEY not found in all-dex.env');
  process.exit(1);
}

const connection = new Connection(RPC_CONNECTION);
const secretKey = bs58.decode(TRADING_PRIVATE_KEY);
const wallet = Keypair.fromSecretKey(secretKey);

const ZAMA_MINT = '5P1rduzUtqN1bhfsyhkdUfbCh2V4HsJ1rwUvpJKQJ6xf';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

async function checkZamaBalance() {
  try {
    console.log(`🔍 Checking ZAMA balance in wallet ${wallet.publicKey.toBase58()}...\n`);
    
    // Get all token accounts
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(
      wallet.publicKey,
      { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
    );
    
    let zamaBalance = 0;
    let zamaDecimals = 9;
    
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      if (parsedInfo.mint === ZAMA_MINT) {
        zamaBalance = parsedInfo.tokenAmount.uiAmount || 0;
        zamaDecimals = parsedInfo.tokenAmount.decimals || 9;
        break;
      }
    }
    
    if (zamaBalance <= 0) {
      console.log(`❌ No ZAMA token found in wallet`);
      return;
    }
    
    console.log(`✅ ZAMA Balance: ${zamaBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })} tokens`);
    console.log(`📊 Decimals: ${zamaDecimals}\n`);
    
    // Calculate 50% to sell
    const amountToSell = zamaBalance * 0.5;
    const amountToSellRaw = Math.floor(amountToSell * Math.pow(10, zamaDecimals));
    
    console.log(`💰 Amount to sell (50%): ${amountToSell.toLocaleString(undefined, { maximumFractionDigits: 4 })} tokens`);
    console.log(`📤 Getting sell quote from Jupiter...\n`);
    
    // Get quote from Jupiter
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
          if (quote.error) {
            if (quote.error.includes('not tradable') || quote.error.includes('TOKEN_NOT_TRADABLE')) {
              console.log(`❌ Token ZAMA is not tradable on Jupiter`);
              return;
            }
            quote = null;
            continue;
          }
          if (quote.data) quote = quote.data;
          if (quote.outAmount) break;
        }
      } catch (e: any) {
        console.warn(`⚠️ Quote error: ${e.message}`);
      }
    }
    
    if (!quote || !quote.outAmount) {
      console.log(`❌ Failed to get quote from Jupiter`);
      return;
    }
    
    // Calculate SOL received
    const solReceived = parseFloat(quote.outAmount) / 1e9;
    const pricePerToken = solReceived / amountToSell; // SOL per token
    
    // Get SOL price in USD
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    const usdReceived = solReceived * solPriceUsd;
    
    console.log(`\n📊 ===== SELL QUOTE =====`);
    console.log(`Token: ZAMA (${ZAMA_MINT})`);
    console.log(`Amount to sell: ${amountToSell.toLocaleString(undefined, { maximumFractionDigits: 4 })} tokens`);
    console.log(`\n💰 SOL Received: ${solReceived.toFixed(6)} SOL`);
    console.log(`💵 USD Value: $${usdReceived.toFixed(2)}`);
    console.log(`📈 Price per token: ${pricePerToken.toFixed(8)} SOL/token`);
    console.log(`\n📦 Remaining after sell: ${(zamaBalance - amountToSell).toLocaleString(undefined, { maximumFractionDigits: 4 })} tokens`);
    console.log(`\n✅ Quote valid. Ready to execute sell.`);
    
  } catch (error: any) {
    console.error('❌ Error:', error.message);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  }
}

checkZamaBalance().then(() => {
  console.log('\n✅ Done!');
  process.exit(0);
}).catch((e) => {
  console.error('❌ Fatal error:', e);
  process.exit(1);
});
