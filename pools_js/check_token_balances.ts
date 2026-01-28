import { Connection, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddress } from '@solana/spl-token';
import dotenv from 'dotenv';
import * as path from 'path';
import * as fs from 'fs';
import { fileURLToPath } from 'url';

// Get __dirname equivalent for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment
const envFile = path.join(__dirname, 'all-dex.env');
dotenv.config({ path: envFile });

const RPC_CONNECTION = process.env.RPC_CONNECTION || 'https://api.mainnet-beta.solana.com';
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY;

interface TokenBalance {
  mint: string;
  symbol?: string;
  name?: string;
  balance: number;
  decimals: number;
  uiAmount: number;
  solValue?: number;
  usdValue?: number;
}

async function getSOLPrice(): Promise<number> {
  try {
    const response = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const data = await response.json();
    return data.solana?.usd || 0;
  } catch (e) {
    console.warn('Failed to fetch SOL price, using 0');
    return 0;
  }
}

async function getTokenPrice(mint: string): Promise<{ price: number | null; source: string }> {
  try {
    // Try Jupiter price API first (more reliable)
    try {
      const jupResponse = await fetch(`https://price.jup.ag/v4/price?ids=${mint}`, {
        signal: AbortSignal.timeout(5000)
      });
      if (jupResponse.ok) {
        const jupData = await jupResponse.json();
        if (jupData.data?.[mint]?.price) {
          return { price: jupData.data[mint].price, source: 'Jupiter' };
        }
      }
    } catch (e) {
      // Continue to next source
    }
    
    // Try Birdeye API
    try {
      const response = await fetch(`https://public-api.birdeye.so/defi/price?address=${mint}`, {
        headers: {
          'X-API-KEY': process.env.BIRDEYE_API_KEY || ''
        },
        signal: AbortSignal.timeout(5000)
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.data?.value) {
          return { price: data.data.value, source: 'Birdeye' };
        }
      }
    } catch (e) {
      // Continue to next source
    }
    
    // Try DexScreener as last resort
    try {
      const dexResponse = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, {
        signal: AbortSignal.timeout(5000)
      });
      if (dexResponse.ok) {
        const dexData = await dexResponse.json();
        if (dexData.pairs && dexData.pairs.length > 0) {
          const pair = dexData.pairs[0];
          if (pair.priceUsd) {
            return { price: parseFloat(pair.priceUsd), source: 'DexScreener' };
          }
        }
      }
    } catch (e) {
      // All sources failed
    }
    
    return { price: null, source: 'N/A' };
  } catch (e) {
    return { price: null, source: 'Error' };
  }
}

async function getTokenMetadata(mint: string): Promise<{ symbol?: string; name?: string }> {
  try {
    const metadataUrl = `https://api.mainnet-beta.solana.com`;
    const conn = new Connection(metadataUrl);
    const mintPubkey = new PublicKey(mint);
    
    // Try to get metadata from Metaplex
    const metadataResponse = await fetch(
      `https://api.mainnet-beta.solana.com/v1/token-metadata/${mint}`,
      {
        headers: {
          'Accept': 'application/json'
        }
      }
    ).catch(() => null);
    
    if (metadataResponse?.ok) {
      const metadata = await metadataResponse.json();
      return {
        symbol: metadata.symbol || undefined,
        name: metadata.name || undefined
      };
    }
    
    return {};
  } catch (e) {
    return {};
  }
}

async function checkTokenBalances() {
  if (!TRADING_PRIVATE_KEY) {
    console.log('❌ TRADING_PRIVATE_KEY not found in environment');
    return;
  }

  try {
    const bs58 = (await import('bs58')).default;
    const { Keypair } = await import('@solana/web3.js');
    
    const secretKey = bs58.decode(TRADING_PRIVATE_KEY);
    const wallet = Keypair.fromSecretKey(secretKey);
    const connection = new Connection(RPC_CONNECTION);
    
    console.log('📊 Checking Token Balances\n');
    console.log(`Wallet: ${wallet.publicKey.toBase58()}`);
    console.log(`RPC: ${RPC_CONNECTION.replace(/\/v2\/[^/]+/, '/v2/***')}\n`);
    
    // Get SOL balance
    const solBalance = await connection.getBalance(wallet.publicKey);
    const solAmount = solBalance / 1e9;
    const solPrice = await getSOLPrice();
    const solUsdValue = solAmount * solPrice;
    
    console.log(`💰 SOL Balance: ${solAmount.toFixed(4)} SOL ($${solUsdValue.toFixed(2)})\n`);
    
    // Get all token accounts
    console.log('🔍 Fetching token accounts...');
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(
      wallet.publicKey,
      {
        programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
      }
    );
    
    if (tokenAccounts.value.length === 0) {
      console.log('✅ No token accounts found');
      return;
    }
    
    console.log(`Found ${tokenAccounts.value.length} token account(s)\n`);
    
    const tokens: TokenBalance[] = [];
    const SOL_MINT = 'So11111111111111111111111111111111111111112';
    
    // Process each token account
    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      const mint = parsedInfo.mint;
      const amount = parsedInfo.tokenAmount.amount;
      const decimals = parsedInfo.tokenAmount.decimals;
      const uiAmount = parsedInfo.tokenAmount.uiAmount;
      
      // Skip if balance is 0 or very small
      if (!uiAmount || uiAmount < 0.000001) continue;
      
      // Skip SOL (wrapped SOL)
      if (mint === SOL_MINT) continue;
      
      const token: TokenBalance = {
        mint,
        balance: parseFloat(amount),
        decimals,
        uiAmount: uiAmount
      };
      
      // Get metadata
      const metadata = await getTokenMetadata(mint);
      token.symbol = metadata.symbol || mint.slice(0, 8) + '...';
      token.name = metadata.name;
      
      // Get price
      const priceResult = await getTokenPrice(mint);
      if (priceResult.price) {
        token.usdValue = uiAmount * priceResult.price;
        // Convert to SOL value
        token.solValue = token.usdValue / solPrice;
      }
      
      tokens.push(token);
      
      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    // Sort by USD value (descending)
    tokens.sort((a, b) => (b.usdValue || 0) - (a.usdValue || 0));
    
    // Display results
    console.log('📋 Token Holdings:\n');
    console.log('─'.repeat(100));
    console.log(`${'Token'.padEnd(25)} ${'Balance'.padEnd(20)} ${'USD Value'.padEnd(15)} ${'SOL Value'.padEnd(15)} ${'Mint'.padEnd(15)}`);
    console.log('─'.repeat(100));
    
    let totalUsdValue = 0;
    let totalSolValue = 0;
    
    for (const token of tokens) {
      const symbol = (token.symbol || token.mint.slice(0, 12)).padEnd(25);
      const balance = token.uiAmount.toFixed(4).padEnd(20);
      const usdValue = token.usdValue ? `$${token.usdValue.toFixed(2)}`.padEnd(15) : 'N/A'.padEnd(15);
      const solValue = token.solValue ? `${token.solValue.toFixed(6)} SOL`.padEnd(15) : 'N/A'.padEnd(15);
      const mintShort = token.mint.slice(0, 8) + '...';
      
      console.log(`${symbol} ${balance} ${usdValue} ${solValue} ${mintShort}`);
      
      if (token.usdValue) totalUsdValue += token.usdValue;
      if (token.solValue) totalSolValue += token.solValue;
    }
    
    console.log('─'.repeat(100));
    console.log(`\n💵 Total Token Value: $${totalUsdValue.toFixed(2)} (${totalSolValue.toFixed(6)} SOL)`);
    console.log(`💰 Total Portfolio Value: $${(solUsdValue + totalUsdValue).toFixed(2)} (${(solAmount + totalSolValue).toFixed(6)} SOL)`);
    console.log(`\n📊 Portfolio Breakdown:`);
    console.log(`   SOL: ${solAmount.toFixed(4)} SOL (${((solAmount / (solAmount + totalSolValue)) * 100).toFixed(2)}%)`);
    console.log(`   Tokens: ${totalSolValue.toFixed(6)} SOL (${((totalSolValue / (solAmount + totalSolValue)) * 100).toFixed(2)}%)`);
    
    // Save detailed report
    const report = {
      wallet: wallet.publicKey.toBase58(),
      timestamp: new Date().toISOString(),
      solBalance: solAmount,
      solUsdValue,
      tokens: tokens.map(t => ({
        mint: t.mint,
        symbol: t.symbol,
        name: t.name,
        balance: t.uiAmount,
        usdValue: t.usdValue,
        solValue: t.solValue
      })),
      totalTokenUsdValue: totalUsdValue,
      totalTokenSolValue: totalSolValue,
      totalPortfolioUsdValue: solUsdValue + totalUsdValue,
      totalPortfolioSolValue: solAmount + totalSolValue
    };
    
    const reportPath = path.join(__dirname, 'wallet_token_report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    
    console.log(`\n💾 Detailed report saved to: wallet_token_report.json`);
    
  } catch (error: any) {
    console.error('❌ Error checking token balances:', error.message);
    console.error(error.stack);
  }
}

checkTokenBalances();
