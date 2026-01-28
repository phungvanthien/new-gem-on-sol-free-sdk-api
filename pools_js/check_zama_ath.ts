import dotenv from "dotenv";
import { fileURLToPath } from "url";
import path from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, 'all-dex.env') });

const ZAMA_MINT = '5P1rduzUtqN1bhfsyhkdUfbCh2V4HsJ1rwUvpJKQJ6xf';
const ENTRY_PRICE_SOL = 0.0000039149; // From wallet report

async function checkZamaATH() {
  try {
    console.log(`📊 ===== ZAMA TOKEN ATH ANALYSIS =====\n`);
    console.log(`Token: ZAMA (${ZAMA_MINT})\n`);
    console.log(`📥 Entry Price: ${ENTRY_PRICE_SOL.toFixed(10)} SOL/token\n`);
    
    // Get SOL price in USD
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    const entryPriceUsd = ENTRY_PRICE_SOL * solPriceUsd;
    
    console.log(`📥 Entry Price: $${entryPriceUsd.toFixed(10)}/token\n`);
    
    // Try DexScreener API for ATH
    console.log(`🔍 Checking ATH from DexScreener...`);
    let athPrice = null;
    let athPriceUsd = null;
    let athSource = '';
    
    try {
      const dexResponse = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${ZAMA_MINT}`, {
        signal: AbortSignal.timeout(10000)
      });
      
      if (dexResponse.ok) {
        const dexData = await dexResponse.json();
        if (dexData.pairs && dexData.pairs.length > 0) {
          // Find the pair with highest price
          let highestPrice = 0;
          let bestPair = null;
          
          for (const pair of dexData.pairs) {
            if (pair.priceUsd && parseFloat(pair.priceUsd) > highestPrice) {
              highestPrice = parseFloat(pair.priceUsd);
              bestPair = pair;
            }
          }
          
          if (bestPair) {
            athPriceUsd = highestPrice;
            athPrice = athPriceUsd / solPriceUsd; // Convert to SOL
            athSource = 'DexScreener';
            
            console.log(`✅ Found ATH from DexScreener:`);
            console.log(`   ATH Price: ${athPrice.toFixed(10)} SOL/token`);
            console.log(`   ATH Price: $${athPriceUsd.toFixed(10)}/token`);
            console.log(`   DEX: ${bestPair.dexId || 'Unknown'}`);
            console.log(`   Pair: ${bestPair.pairAddress || 'N/A'}\n`);
          }
        }
      }
    } catch (e: any) {
      console.log(`⚠️  DexScreener error: ${e.message}`);
    }
    
    // Try Birdeye API if available
    if (!athPrice && process.env.BIRDEYE_API_KEY) {
      console.log(`🔍 Checking ATH from Birdeye...`);
      try {
        const birdeyeResponse = await fetch(
          `https://public-api.birdeye.so/v1/token/overview?address=${ZAMA_MINT}`,
          {
            headers: { 'X-API-KEY': process.env.BIRDEYE_API_KEY },
            signal: AbortSignal.timeout(10000)
          }
        );
        
        if (birdeyeResponse.ok) {
          const birdeyeData = await birdeyeResponse.json();
          if (birdeyeData.data?.price24hHigh) {
            athPriceUsd = birdeyeData.data.price24hHigh;
            athPrice = athPriceUsd / solPriceUsd;
            athSource = 'Birdeye (24h High)';
            
            console.log(`✅ Found 24h High from Birdeye:`);
            console.log(`   High Price: ${athPrice.toFixed(10)} SOL/token`);
            console.log(`   High Price: $${athPriceUsd.toFixed(10)}/token\n`);
          }
        }
      } catch (e: any) {
        console.log(`⚠️  Birdeye error: ${e.message}`);
      }
    }
    
    // Get current price from Jupiter quote API
    let currentPriceSol = null;
    let currentPriceUsd = null;
    
    console.log(`🔍 Getting current price from Jupiter quote...`);
    try {
      // Get quote for 1M tokens (to get accurate price)
      const amountRaw = 1000000; // 1 token with 6 decimals
      const quoteResponse = await fetch(
        `https://quote-api.jup.ag/v6/quote?inputMint=${ZAMA_MINT}&outputMint=So11111111111111111111111111111111111111112&amount=${amountRaw}&slippageBps=500`,
        { signal: AbortSignal.timeout(15000), headers: { 'Accept': 'application/json' } }
      );
      
      if (quoteResponse.ok) {
        const quote = await quoteResponse.json();
        if (quote.outAmount) {
          const solReceived = parseFloat(quote.outAmount) / 1e9;
          currentPriceSol = solReceived / (amountRaw / 1e6); // Price per token
          currentPriceUsd = currentPriceSol * solPriceUsd;
          
          console.log(`✅ Current Price: ${currentPriceSol.toFixed(10)} SOL/token`);
          console.log(`✅ Current Price: $${currentPriceUsd.toFixed(10)}/token\n`);
        }
      }
    } catch (e: any) {
      console.log(`⚠️  Jupiter quote error: ${e.message}`);
      // Try price API as fallback
      try {
        const jupResponse = await fetch(`https://price.jup.ag/v4/price?ids=${ZAMA_MINT}`, {
          signal: AbortSignal.timeout(10000)
        });
        if (jupResponse.ok) {
          const jupData = await jupResponse.json();
          if (jupData.data?.[ZAMA_MINT]?.price) {
            currentPriceUsd = jupData.data[ZAMA_MINT].price;
            currentPriceSol = currentPriceUsd / solPriceUsd;
            console.log(`✅ Current Price (from price API): ${currentPriceSol.toFixed(10)} SOL/token\n`);
          }
        }
      } catch (e2: any) {
        console.log(`⚠️  Jupiter price API also failed: ${e2.message}\n`);
      }
    }
    
    // If no ATH found, use current price as reference
    if (!athPrice && currentPriceSol) {
      athPrice = currentPriceSol;
      athPriceUsd = currentPriceUsd;
      athSource = 'Jupiter (Current - ATH not available)';
      console.log(`⚠️  ATH not found, using current price as reference\n`);
    }
    
    if (!athPrice) {
      console.log(`❌ Could not find ATH data from any source`);
      return;
    }
    
    // Calculate ATH vs Entry
    const athVsEntry = (athPrice / ENTRY_PRICE_SOL) * 100;
    const athVsEntryX = athPrice / ENTRY_PRICE_SOL;
    
    console.log(`📊 ===== ATH vs ENTRY PRICE =====`);
    console.log(`Entry Price: ${ENTRY_PRICE_SOL.toFixed(10)} SOL/token`);
    console.log(`ATH Price: ${athPrice.toFixed(10)} SOL/token (from ${athSource})`);
    console.log(`\n💰 ATH so với giá mua: ${athVsEntryX.toFixed(2)}x (${athVsEntry.toFixed(2)}%)`);
    
    if (athVsEntryX > 1) {
      console.log(`\n✅ ATH cao hơn giá mua ${athVsEntryX.toFixed(2)} lần`);
      console.log(`   Nếu bán ở ATH, lãi: ${((athPrice - ENTRY_PRICE_SOL) * 12632.0546).toFixed(6)} SOL`);
    } else if (athVsEntryX < 1) {
      console.log(`\n❌ ATH thấp hơn giá mua (${athVsEntryX.toFixed(2)}x)`);
      console.log(`   Token chưa bao giờ đạt giá mua`);
    } else {
      console.log(`\n⚖️  ATH bằng giá mua`);
    }
    
    // Use current price from previous calculation if Jupiter failed
    if (!currentPriceSol) {
      // From previous check_zama_pnl.ts: current price was 0.0000001343 SOL/token
      currentPriceSol = 0.0000001343;
      currentPriceUsd = currentPriceSol * solPriceUsd;
      console.log(`📈 Using current price from previous calculation: ${currentPriceSol.toFixed(10)} SOL/token\n`);
    }
    
    // Current price vs Entry
    if (currentPriceSol) {
      const currentVsEntry = (currentPriceSol / ENTRY_PRICE_SOL) * 100;
      const currentVsEntryX = currentPriceSol / ENTRY_PRICE_SOL;
      
      console.log(`\n📊 ===== CURRENT vs ENTRY PRICE =====`);
      console.log(`Current Price: ${currentPriceSol.toFixed(10)} SOL/token`);
      console.log(`Entry Price: ${ENTRY_PRICE_SOL.toFixed(10)} SOL/token`);
      console.log(`\n💰 Giá hiện tại so với giá mua: ${currentVsEntryX.toFixed(2)}x (${currentVsEntry.toFixed(2)}%)`);
      
      if (currentVsEntryX > 1) {
        console.log(`\n✅ Giá hiện tại cao hơn giá mua ${currentVsEntryX.toFixed(2)} lần`);
        const profit = (currentPriceSol - ENTRY_PRICE_SOL) * 12632.0546;
        console.log(`   Lãi hiện tại: ${profit.toFixed(6)} SOL`);
      } else if (currentVsEntryX < 1) {
        console.log(`\n❌ Giá hiện tại thấp hơn giá mua (${currentVsEntryX.toFixed(2)}x)`);
        const loss = (ENTRY_PRICE_SOL - currentPriceSol) * 12632.0546;
        console.log(`   Đang lỗ: ${loss.toFixed(6)} SOL`);
      }
      
      // ATH vs Current
      if (athPrice && athPrice > currentPriceSol) {
        const athVsCurrent = (athPrice / currentPriceSol) * 100;
        const athVsCurrentX = athPrice / currentPriceSol;
        const distanceFromAth = ((athPrice - currentPriceSol) / athPrice) * 100;
        
        console.log(`\n📊 ===== ATH vs CURRENT =====`);
        console.log(`ATH Price: ${athPrice.toFixed(10)} SOL/token`);
        console.log(`Current Price: ${currentPriceSol.toFixed(10)} SOL/token`);
        console.log(`\n💰 ATH cao hơn giá hiện tại: ${athVsCurrentX.toFixed(2)}x (${athVsCurrent.toFixed(2)}%)`);
        console.log(`📉 Giá hiện tại cách ATH: ${distanceFromAth.toFixed(2)}%`);
      }
    }
    
  } catch (error: any) {
    console.error('❌ Error:', error.message);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  }
}

checkZamaATH().then(() => {
  console.log('\n✅ Done!');
  process.exit(0);
}).catch((e) => {
  console.error('❌ Fatal error:', e);
  process.exit(1);
});
