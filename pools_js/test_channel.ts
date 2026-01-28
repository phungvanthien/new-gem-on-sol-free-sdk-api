// Test sending message to Dashboard channel
import { Telegraf } from 'telegraf';
import dotenv from 'dotenv';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, 'all-dex.env') });

const BOT_TOKEN = process.env.BOT_TOKEN;
const DASHBOARD_CHANNEL_ID = process.env.Dashboard_channel_id || process.env.DASHBOARD_CHANNEL_ID || '-1003502670290';

if (!BOT_TOKEN) {
  console.error('❌ BOT_TOKEN not found in all-dex.env');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

async function testChannel() {
  try {
    console.log('🔍 Testing channel connection...\n');
    console.log(`Channel ID: ${DASHBOARD_CHANNEL_ID}\n`);
    
    // Test 1: Send simple message
    console.log('📤 Sending test message...');
    const testMsg = '✅ Bot đã được kết nối với channel!\n\nĐang tạo portfolio report...';
    await bot.telegram.sendMessage(DASHBOARD_CHANNEL_ID, testMsg);
    console.log('✅ Test message sent successfully!\n');
    
    // Test 2: Get channel info
    try {
      const chat = await bot.telegram.getChat(DASHBOARD_CHANNEL_ID);
      console.log('📋 Channel Info:');
      console.log(`   Title: ${(chat as any).title || 'N/A'}`);
      console.log(`   Type: ${chat.type}`);
      console.log(`   ID: ${chat.id}`);
      console.log('✅ Channel accessible!\n');
    } catch (e: any) {
      console.log(`⚠️ Cannot get channel info: ${e.message}\n`);
    }
    
    console.log('✅ Channel test completed successfully!');
    console.log('📊 Bot can now send portfolio reports to the channel.\n');
    
  } catch (error: any) {
    console.error('❌ Error testing channel:', error.message);
    if (error.message.includes('chat not found')) {
      console.error('\n⚠️ Bot may not be added to the channel yet.');
      console.error('Please ensure:');
      console.error('1. Bot is added to channel as Administrator');
      console.error('2. Bot has "Post Messages" permission');
      console.error('3. Channel ID is correct:', DASHBOARD_CHANNEL_ID);
    } else if (error.message.includes('not enough rights')) {
      console.error('\n⚠️ Bot does not have permission to post messages.');
      console.error('Please enable "Post Messages" permission for the bot in channel settings.');
    }
    process.exit(1);
  }
}

testChannel().then(() => {
  console.log('✅ All tests passed!');
  process.exit(0);
}).catch(e => {
  console.error('❌ Test failed:', e);
  process.exit(1);
});
