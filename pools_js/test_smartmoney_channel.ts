/**
 * Test script to send a test alert to Smartmoneygems_channel
 */

import { Telegraf } from "telegraf";
import * as dotenv from "dotenv";
import * as path from "path";
import { fileURLToPath } from "url";

// Load environment variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Try to load all-dex.env first, then fallback to .env
const envFile = process.env.ENV_FILE || path.join(__dirname, "all-dex.env");
dotenv.config({ path: envFile });
dotenv.config({ path: path.join(__dirname, ".env") });

const BOT_TOKEN = process.env.BOT_TOKEN || "";
const SMARTMONEY_CHANNEL_ID = process.env.SMARTMONEY_CHANNEL_ID || process.env.Smartmoneygems_channel || "";

if (!BOT_TOKEN) {
  console.error("❌ BOT_TOKEN not found in environment variables");
  process.exit(1);
}

if (!SMARTMONEY_CHANNEL_ID) {
  console.error("❌ SMARTMONEY_CHANNEL_ID not found in environment variables");
  console.log("   Looking for: SMARTMONEY_CHANNEL_ID or Smartmoneygems_channel");
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

async function sendTestAlert() {
  try {
    console.log(`\n🧪 Testing Smart Money Channel Alert`);
    console.log(`   Channel ID: ${SMARTMONEY_CHANNEL_ID}`);
    console.log(`   Bot Token: ${BOT_TOKEN.slice(0, 10)}...`);
    
    // Create a test message similar to the actual alert format
    let testMsg = `🎯 <b>TOP 1 SMART MONEY GEM (TEST)</b>\n\n`;
    testMsg += `💰 <b>Test Token (TEST)</b>\n\n`;
    testMsg += `💎 <b>GEM SCORE: 75/100</b>\n`;
    testMsg += `🎯 <b>VERDICT: STRONG BUY</b>\n`;
    testMsg += `📊 <b>Adjusted Score: 77.0/100</b>\n`;
    testMsg += `📈 <b>Data Completeness: 85.7%</b>\n`;
    testMsg += `🎲 <b>Confidence: HIGH</b>\n\n`;
    testMsg += `📊 <b>Score Breakdown:</b>\n`;
    testMsg += `• 🛡️ Anti-Rug: 16/20\n`;
    testMsg += `• 🎭 Meme Strength: 10/12\n`;
    testMsg += `• 📈 Early Traction: 12/15\n`;
    testMsg += `• 💰 Liquidity: 11/15\n`;
    testMsg += `• 🧠 Dev & Deployer: 12/15\n`;
    testMsg += `• 👥 Community: 0/10\n`;
    testMsg += `• ⚖️ Tokenomics: 6/8\n\n`;
    testMsg += `🔗 <a href="https://solscan.io/token/TestToken">View Token</a> | `;
    testMsg += `<a href="https://dexscreener.com/solana/TestToken">DexScreener</a>\n`;
    testMsg += `🏊 <a href="https://solscan.io/account/TestPool">View Pool</a>\n\n`;
    testMsg += `📍 Source: Test DEX\n`;
    testMsg += `⏰ Pool Age: 5 minutes\n\n`;
    testMsg += `✅ <i>This is a test message to verify bot permissions</i>`;
    
    console.log(`\n📤 Sending test message...`);
    const result = await bot.telegram.sendMessage(SMARTMONEY_CHANNEL_ID, testMsg, {
      parse_mode: 'HTML',
    });
    
    console.log(`\n✅ SUCCESS! Test alert sent to channel ${SMARTMONEY_CHANNEL_ID}`);
    console.log(`   Message ID: ${result.message_id}`);
    console.log(`   Date: ${new Date(result.date * 1000).toISOString()}`);
    console.log(`\n🎉 Bot has permission to send messages to Smart Money channel!`);
    
  } catch (error: any) {
    console.error(`\n❌ FAILED to send test alert:`);
    console.error(`   Error: ${error.message || error}`);
    
    if (error.response) {
      console.error(`   Response:`, JSON.stringify(error.response, null, 2));
    }
    
    if (error.code === 400) {
      console.error(`\n💡 Possible issues:`);
      console.error(`   • Bot is not a member of the channel`);
      console.error(`   • Bot doesn't have permission to send messages`);
      console.error(`   • Channel ID is incorrect`);
    } else if (error.code === 403) {
      console.error(`\n💡 Possible issues:`);
      console.error(`   • Bot was removed from the channel`);
      console.error(`   • Bot doesn't have admin rights in the channel`);
    }
    
    process.exit(1);
  }
}

// Run test
sendTestAlert()
  .then(() => {
    console.log(`\n✅ Test completed successfully`);
    process.exit(0);
  })
  .catch((error) => {
    console.error(`\n❌ Test failed:`, error);
    process.exit(1);
  });
