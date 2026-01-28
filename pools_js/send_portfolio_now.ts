// Force send portfolio report now
import { Connection, PublicKey, Keypair } from '@solana/web3.js';
import { Telegraf } from 'telegraf';
import bs58 from 'bs58';
import dotenv from 'dotenv';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, 'all-dex.env') });

const BOT_TOKEN = process.env.BOT_TOKEN || '';
const DASHBOARD_CHANNEL_ID = process.env.Dashboard_channel_id || process.env.DASHBOARD_CHANNEL_ID || '-1003502670290';
const RPC_CONNECTION = process.env.RPC_CONNECTION || 'https://api.mainnet-beta.solana.com';
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY || '';

if (!BOT_TOKEN || !TRADING_PRIVATE_KEY) {
  console.error('❌ Missing BOT_TOKEN or TRADING_PRIVATE_KEY');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
const connection = new Connection(RPC_CONNECTION);
const secretKey = bs58.decode(TRADING_PRIVATE_KEY);
const wallet = Keypair.fromSecretKey(secretKey);

async function getTokenPrice(mint: string): Promise<number | null> {
  try {
    const jupResponse = await fetch(`https://price.jup.ag/v4/price?ids=${mint}`, {
      signal: AbortSignal.timeout(5000)
    });
    if (jupResponse.ok) {
      const jupData = await jupResponse.json();
      if (jupData.data?.[mint]?.price) {
        return jupData.data[mint].price;
      }
    }
    return null;
  } catch (e) {
    return null;
  }
}

async function fetchTokenMetadata(mint: string) {
  try {
    const mintPk = new PublicKey(mint);
    const programPk = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from('metadata'), programPk.toBuffer(), mintPk.toBuffer()],
      programPk
    );
    const acct = await connection.getAccountInfo(pda, 'confirmed');
    if (!acct?.data) return null;

    const buf = Buffer.from(acct.data);
    let i = 0;
    i += 1; // key
    i += 32; // update authority
    i += 32; // mint

    const readRustString = (buf: Buffer, offset: number) => {
      const len = buf.readUInt32LE(offset);
      const str = buf.slice(offset + 4, offset + 4 + len).toString('utf-8').replace(/\0/g, '');
      return { value: str, next: offset + 4 + len };
    };

    const name = readRustString(buf, i);
    i = name.next;
    const symbol = readRustString(buf, i);
    i = symbol.next;
    const uri = readRustString(buf, i);

    return { name: name.value, symbol: symbol.value, uri: uri.value };
  } catch (e) {
    return null;
  }
}

async function sendPortfolioNow() {
  try {
    console.log('📊 Generating portfolio report...\n');
    console.log(`Wallet: ${wallet.publicKey.toBase58()}`);
    console.log(`Channel: ${DASHBOARD_CHANNEL_ID}\n`);

    // Get SOL balance
    const solBalance = await connection.getBalance(wallet.publicKey);
    const solAmount = solBalance / 1e9;

    // Get SOL price
    const solPriceResponse = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const solPriceData = await solPriceResponse.json();
    const solPriceUsd = solPriceData.solana?.usd || 0;
    const solValueUsd = solAmount * solPriceUsd;

    console.log(`💰 SOL Balance: ${solAmount.toFixed(4)} SOL ($${solValueUsd.toFixed(2)})\n`);

    // Get token accounts
    console.log('🔍 Fetching token accounts...');
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(
      wallet.publicKey,
      { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
    );

    console.log(`Found ${tokenAccounts.value.length} token account(s)\n`);

    const SOL_MINT = 'So11111111111111111111111111111111111111112';
    const tokens: Array<{
      mint: string;
      symbol: string;
      name?: string;
      balance: number;
      valueUsd: number;
      valueSol: number;
      currentPrice?: number;
    }> = [];

    let totalTokenValueUsd = 0;
    let totalTokenValueSol = 0;

    for (const account of tokenAccounts.value) {
      const parsedInfo = account.account.data.parsed.info;
      const mint = parsedInfo.mint;
      const uiAmount = parsedInfo.tokenAmount.uiAmount;

      if (!uiAmount || uiAmount < 0.000001 || mint === SOL_MINT) continue;

      const metadata = await fetchTokenMetadata(mint);
      const currentPrice = await getTokenPrice(mint);

      let valueUsd = 0;
      let valueSol = 0;

      if (currentPrice) {
        valueUsd = uiAmount * currentPrice;
        valueSol = valueUsd / solPriceUsd;
        totalTokenValueUsd += valueUsd;
        totalTokenValueSol += valueSol;
      }

      tokens.push({
        mint,
        symbol: metadata?.symbol || mint.slice(0, 8) + '...',
        name: metadata?.name,
        balance: uiAmount,
        valueUsd,
        valueSol,
        currentPrice: currentPrice || undefined
      });

      await new Promise(resolve => setTimeout(resolve, 100));
    }

    tokens.sort((a, b) => b.valueUsd - a.valueUsd);
    const significantTokens = tokens.filter(t => t.valueSol > 0.01);

    // Build message
    const totalPortfolioValueUsd = solValueUsd + totalTokenValueUsd;
    const totalPortfolioValueSol = solAmount + totalTokenValueSol;

    let message = `📊 <b>Portfolio Report</b>\n\n`;
    message += `💰 <b>Wallet Value</b>\n`;
    message += `Total Portfolio: $${totalPortfolioValueUsd.toFixed(2)} (${totalPortfolioValueSol.toFixed(4)} SOL)\n`;
    message += `SOL Balance: ${solAmount.toFixed(4)} SOL ($${solValueUsd.toFixed(2)})\n`;
    message += `Token Value: $${totalTokenValueUsd.toFixed(2)} (${totalTokenValueSol.toFixed(4)} SOL)\n\n`;

    if (significantTokens.length > 0) {
      message += `📋 <b>Token Holdings</b> (${significantTokens.length} tokens)\n\n`;

      for (const token of significantTokens.slice(0, 20)) {
        message += `🔹 <b>${token.symbol}</b>`;
        if (token.name) message += ` (${token.name})`;
        message += `\n`;
        message += `   Mint: <code>${token.mint}</code>\n`;
        message += `   Balance: ${token.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })}\n`;
        message += `   Value: $${token.valueUsd.toFixed(2)} (${token.valueSol.toFixed(4)} SOL)\n`;
        if (token.currentPrice) {
          message += `   Price: $${token.currentPrice.toFixed(8)}\n`;
        }
        message += `   <a href="https://solscan.io/token/${token.mint}">View on Solscan</a>\n\n`;
      }

      if (significantTokens.length > 20) {
        message += `... and ${significantTokens.length - 20} more tokens\n\n`;
      }
    } else {
      message += `📋 No significant token holdings (>0.01 SOL)\n\n`;
    }

    message += `🕐 Report Time: ${new Date().toLocaleString('en-US', { timeZone: 'UTC' })} UTC\n`;
    message += `🔗 <a href="https://solscan.io/account/${wallet.publicKey.toBase58()}">View Wallet on Solscan</a>`;

    // Send to channel
    console.log('📤 Sending portfolio report to channel...');
    await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, message, {
      parse_mode: 'HTML'
    });

    console.log(`✅ Portfolio report sent successfully to channel ${DASHBOARD_CHANNEL_ID}!`);

  } catch (error: any) {
    console.error('❌ Error:', error.message);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  }
}

sendPortfolioNow().then(() => {
  console.log('\n✅ Done!');
  process.exit(0);
}).catch(e => {
  console.error('❌ Failed:', e);
  process.exit(1);
});
