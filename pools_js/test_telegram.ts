import { Telegraf } from 'telegraf';
import dotenv from 'dotenv';
dotenv.config({ path: 'all-dex.env' });

const bot = new Telegraf(process.env.BOT_TOKEN || '');
const CHANNEL_ID = '-1003579040339';

async function test() {
  try {
    console.log('Testing Telegram send...');
    const result = await bot.telegram.sendMessage(CHANNEL_ID, 'Test message');
    console.log('✅ Sent:', result.message_id);
  } catch (e: any) {
    console.error('❌ Error:', e.message);
  }
  process.exit(0);
}

test();
