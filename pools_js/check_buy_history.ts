import { Connection, PublicKey, clusterApiUrl } from "@solana/web3.js";
import * as dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
const envFile = process.env.ENV_FILE || "all-dex.env";
const envPath = path.join(__dirname, envFile);
dotenv.config({ path: envPath });

const RPC_CONNECTION = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
const connection = new Connection(RPC_CONNECTION, "confirmed");

// Trading wallet address
const TRADING_PRIVATE_KEY = process.env.TRADING_PRIVATE_KEY;
if (!TRADING_PRIVATE_KEY) {
  console.error("❌ TRADING_PRIVATE_KEY not found");
  process.exit(1);
}

import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";
const secretKey = bs58.decode(TRADING_PRIVATE_KEY);
const tradingWallet = Keypair.fromSecretKey(secretKey);
const walletAddress = tradingWallet.publicKey.toBase58();

console.log(`🔍 Checking buy history for wallet: ${walletAddress}\n`);

// Read active positions
const activePositionsPath = path.join(__dirname, "active_positions.json");
const activePositions = JSON.parse(fs.readFileSync(activePositionsPath, "utf-8"));

const tokenMints = Object.keys(activePositions);

console.log(`📊 Found ${tokenMints.length} tokens in active positions:\n`);

// Get recent transactions for the wallet
async function checkBuyHistory() {
  try {
    // Get signatures for the wallet (last 100 transactions)
    console.log("📥 Fetching recent transactions...\n");
    const signatures = await connection.getSignaturesForAddress(
      tradingWallet.publicKey,
      { limit: 100 }
    );

    console.log(`✅ Found ${signatures.length} recent transactions\n`);

    // Check each token
    for (const tokenMint of tokenMints) {
      const position = activePositions[tokenMint];
      console.log(`\n${"=".repeat(60)}`);
      console.log(`Token: ${tokenMint.slice(0, 8)}...${tokenMint.slice(-8)}`);
      console.log(`Amount: ${position.amountSOL} SOL`);
      console.log(`Entry Price: ${position.entryPrice.toFixed(9)} SOL/token`);
      console.log(`Pool: ${position.poolAddress || "N/A"}`);
      console.log(`DEX: ${position.preferredDex || "N/A"}`);
      console.log(`Market: ${position.market || "N/A"}`);

      // Find transactions that might be related to this token
      const relevantTxs: any[] = [];
      
      for (const sigInfo of signatures.slice(0, 50)) {
        try {
          const tx = await connection.getParsedTransaction(sigInfo.signature, {
            maxSupportedTransactionVersion: 0,
          });

          if (!tx) continue;

          // Check if this transaction involves the token mint
          const accounts = tx.transaction.message.accountKeys.map((k: any) => 
            typeof k === 'string' ? k : k.pubkey.toBase58()
          );
          
          // Check post token balances for this token
          const postTokenBalances = tx.meta?.postTokenBalances || [];
          const hasToken = postTokenBalances.some((b: any) => 
            b.mint === tokenMint && 
            parseFloat(b.uiTokenAmount.uiAmountString || "0") > 0
          );

          if (hasToken) {
            // Check pre token balances
            const preTokenBalances = tx.meta?.preTokenBalances || [];
            const preBalance = preTokenBalances.find((b: any) => b.mint === tokenMint);
            const postBalance = postTokenBalances.find((b: any) => b.mint === tokenMint);
            
            const preAmount = preBalance ? parseFloat(preBalance.uiTokenAmount.uiAmountString || "0") : 0;
            const postAmount = postBalance ? parseFloat(postBalance.uiTokenAmount.uiAmountString || "0") : 0;
            
            if (postAmount > preAmount) {
              // This looks like a buy transaction
              const solBalance = tx.meta?.preBalances?.[0] || 0;
              const solBalanceAfter = tx.meta?.postBalances?.[0] || 0;
              const solSpent = (solBalance - solBalanceAfter) / 1e9;
              
              // Try to determine which API was used
              let apiUsed = "Unknown";
              const logMessages = tx.meta?.logMessages || [];
              const logStr = logMessages.join("\n");
              
              // Check for Bags API indicators
              if (logStr.includes("bags") || logStr.includes("Bags")) {
                apiUsed = "Bags API";
              }
              // Check for Jupiter indicators
              else if (logStr.includes("Jupiter") || logStr.includes("jup") || 
                       logStr.includes("JUP") || accounts.some(a => a.includes("JUP"))) {
                apiUsed = "Jupiter API";
              }
              // Check for vendor-solana-trade indicators
              else if (logStr.includes("vendor") || position.market) {
                apiUsed = `vendor-solana-trade (${position.market || "Unknown"})`;
              }
              
              relevantTxs.push({
                signature: sigInfo.signature,
                blockTime: sigInfo.blockTime,
                solSpent,
                tokensReceived: postAmount - preAmount,
                apiUsed,
                logMessages: logMessages.slice(0, 5), // First 5 log messages
              });
            }
          }
        } catch (e: any) {
          // Skip failed transactions
          continue;
        }
      }

      if (relevantTxs.length > 0) {
        console.log(`\n✅ Found ${relevantTxs.length} potential buy transaction(s):`);
        for (const tx of relevantTxs) {
          const date = tx.blockTime ? new Date(tx.blockTime * 1000).toLocaleString() : "Unknown";
          console.log(`\n  📝 Transaction: ${tx.signature}`);
          console.log(`     Time: ${date}`);
          console.log(`     SOL Spent: ${tx.solSpent.toFixed(6)} SOL`);
          console.log(`     Tokens Received: ${tx.tokensReceived.toFixed(2)}`);
          console.log(`     API Used: ${tx.apiUsed}`);
          console.log(`     Link: https://solscan.io/tx/${tx.signature}`);
          
          if (tx.logMessages && tx.logMessages.length > 0) {
            console.log(`     First logs:`);
            tx.logMessages.forEach((log: string) => {
              if (log.length < 200) {
                console.log(`       - ${log}`);
              }
            });
          }
        }
      } else {
        console.log(`\n⚠️  No buy transaction found in recent 50 transactions`);
        console.log(`   (Token might have been bought earlier or via different method)`);
      }
    }

    console.log(`\n${"=".repeat(60)}\n`);
    console.log("✅ Check complete!");
    
  } catch (error: any) {
    console.error("❌ Error checking buy history:", error.message);
    if (error.stack) console.error(error.stack);
  }
}

checkBuyHistory().then(() => process.exit(0)).catch((e) => {
  console.error(e);
  process.exit(1);
});
