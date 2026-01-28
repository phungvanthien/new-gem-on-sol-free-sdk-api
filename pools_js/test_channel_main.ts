import { Telegraf } from 'telegraf';
import dotenv from 'dotenv';
dotenv.config({ path: 'all-dex.env' });

const bot = new Telegraf(process.env.BOT_TOKEN || '');
const CHANNEL_ID = process.env.CHANNEL_ID || '-1003579040339';

async function test() {
  try {
    console.log(`Testing CHANNEL_ID: ${CHANNEL_ID}`);
    const result = await bot.telegram.sendMessage(CHANNEL_ID, 'Test message from bot - CHANNEL_ID');
    console.log('✅ Sent:', result.message_id);
  } catch (e: any) {
    console.error('❌ Error:', e.message);
    if (e.response) {
      console.error('Response:', JSON.stringify(e.response, null, 2));
    }
  }
  process.exit(0);
}

test();
