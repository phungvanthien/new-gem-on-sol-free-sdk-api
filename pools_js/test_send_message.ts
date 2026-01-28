#!/usr/bin/env tsx
/**
 * Test script to send a test message to channel
 */

import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';
import { Telegraf } from 'telegraf';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, 'all-dex.env'), override: true });

const BOT_TOKEN = process.env.BOT_TOKEN;
const CHANNEL_ID = process.env.CHANNEL_ID;

async function testSendMessage() {
  if (!BOT_TOKEN || !CHANNEL_ID) {
    console.error("❌ BOT_TOKEN or CHANNEL_ID not set");
    process.exit(1);
  }
  
  const bot = new Telegraf(BOT_TOKEN);
  
  try {
    // Get bot info
    const me = await bot.telegram.getMe();
    console.log(`✅ Bot info: @${me.username} (${me.id})`);
    
    // Test send message
    console.log(`📤 Sending test message to channel ${CHANNEL_ID}...`);
    const msg = `🧪 <b>Test Message</b>\n\nBot đang hoạt động và có thể gửi message vào channel này.\n\nTime: ${new Date().toISOString()}`;
    
    await bot.telegram.sendMessage(CHANNEL_ID, msg, {
      parse_mode: 'HTML'
    });
    
    console.log(`✅ Test message sent successfully!`);
    console.log(`✅ Channel ID: ${CHANNEL_ID}`);
    
  } catch (error: any) {
    console.error(`❌ Error:`, error.message);
    if (error.message.includes('chat not found')) {
      console.error(`\n💡 Bot chưa được thêm vào channel hoặc CHANNEL_ID sai`);
    } else if (error.message.includes('not enough rights')) {
      console.error(`\n💡 Bot không có quyền gửi message vào channel`);
    }
    process.exit(1);
  }
  
  process.exit(0);
}

testSendMessage();
