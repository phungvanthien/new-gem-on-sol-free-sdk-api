// Test bot connection and get bot info
import { Telegraf } from 'telegraf';
import dotenv from 'dotenv';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, 'all-dex.env') });

const BOT_TOKEN = process.env.BOT_TOKEN;

if (!BOT_TOKEN) {
  console.error('❌ BOT_TOKEN not found in all-dex.env');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

async function testBot() {
  try {
    console.log('🔍 Testing bot connection...\n');
    
    // Get bot info
    const me = await bot.telegram.getMe();
    console.log('✅ Bot Info:');
    console.log(`   Username: @${me.username}`);
    console.log(`   First Name: ${me.first_name}`);
    console.log(`   ID: ${me.id}`);
    console.log(`   Can Join Groups: ${me.can_join_groups}`);
    console.log(`   Can Read All Group Messages: ${me.can_read_all_group_messages}`);
    console.log(`   Supports Inline Queries: ${me.supports_inline_queries}\n`);
    
    // Test sending message to bot itself (if possible)
    try {
      await bot.telegram.sendMessage(me.id, '✅ Bot is working!');
      console.log('✅ Bot can send messages to itself\n');
    } catch (e: any) {
      console.log(`⚠️ Cannot send message to bot itself: ${e.message}\n`);
    }
    
    console.log('📋 Instructions to add bot to channel:');
    console.log('1. Open channel "New_Gems_Dashboard"');
    console.log('2. Go to channel info/settings');
    console.log('3. Click "Add Members" or "Add Subscribers"');
    console.log('4. Search for: @new_gem_on_solana_bot');
    console.log('5. Add bot to channel');
    console.log('6. Then go to Administrators → Add Administrator → Select bot');
    console.log('7. Enable "Post Messages" permission');
    console.log('8. Save\n');
    
    console.log('💡 Alternative method:');
    console.log('1. In channel, type: @new_gem_on_solana_bot');
    console.log('2. Select bot from suggestions');
    console.log('3. Bot will be added as member');
    console.log('4. Then promote to admin via channel settings\n');
    
  } catch (error: any) {
    console.error('❌ Error testing bot:', error.message);
    if (error.message.includes('Unauthorized')) {
      console.error('\n⚠️ Bot token is invalid or expired!');
      console.error('Please check BOT_TOKEN in all-dex.env');
    }
    process.exit(1);
  }
}

testBot().then(() => {
  console.log('✅ Test completed');
  process.exit(0);
}).catch(e => {
  console.error('❌ Test failed:', e);
  process.exit(1);
});
