// Quick script to check wallet status and PnL
const { Connection, PublicKey, Keypair } = require('@solana/web3.js');
const bs58 = require('bs58');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, 'all-dex.env') });

async function checkWalletStatus() {
  try {
    const pk = process.env.TRADING_PRIVATE_KEY;
    if (!pk) {
      console.log('❌ TRADING_PRIVATE_KEY not found');
      return;
    }
    
    const secretKey = bs58.decode(pk);
    const wallet = Keypair.fromSecretKey(secretKey);
    const conn = new Connection(process.env.RPC_CONNECTION || 'https://api.mainnet-beta.solana.com');
    
    console.log('📊 Wallet Status Check\n');
    console.log(`Wallet Address: ${wallet.publicKey.toBase58()}`);
    console.log(`RPC: ${process.env.RPC_CONNECTION?.replace(/\/v2\/[^/]+/, '/v2/***') || 'default'}\n`);
    
    // Get SOL balance
    const balance = await conn.getBalance(wallet.publicKey);
    const solBalance = balance / 1e9;
    console.log(`Current SOL Balance: ${solBalance.toFixed(4)} SOL`);
    
    // Initial balance from env or estimate
    const initialBalance = 0.9996; // From bot logs
    const pnl = solBalance - initialBalance;
    const pnlPercent = (pnl / initialBalance) * 100;
    
    console.log(`Initial Balance: ${initialBalance.toFixed(4)} SOL`);
    console.log(`PnL: ${pnl >= 0 ? '+' : ''}${pnl.toFixed(4)} SOL (${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%)\n`);
    
    // Get recent transactions
    console.log('📝 Recent Transactions:');
    const signatures = await conn.getSignaturesForAddress(wallet.publicKey, { limit: 10 });
    for (const sig of signatures.slice(0, 5)) {
      const status = await conn.getSignatureStatus(sig.signature);
      const statusText = status.value?.err ? '❌ FAILED' : '✅ SUCCESS';
      console.log(`  ${statusText} ${sig.signature.slice(0, 16)}... (${new Date(sig.blockTime * 1000).toLocaleTimeString()})`);
    }
    
    console.log(`\n🔗 View on Solscan: https://solscan.io/account/${wallet.publicKey.toBase58()}`);
  } catch (e) {
    console.error('Error:', e);
  }
}

checkWalletStatus();
