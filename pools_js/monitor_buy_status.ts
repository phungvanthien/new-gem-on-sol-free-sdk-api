#!/usr/bin/env tsx
/**
 * Monitor bot buy status - check if bot is ready and why pools are being rejected
 */

import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, 'all-dex.env'), override: true });

const LOG_FILE = path.join(__dirname, 'logs/bot.out.log');
const POSITIONS_FILE = path.join(__dirname, 'active_positions.json');

function checkConfig() {
  console.log('=== BOT CONFIGURATION ===\n');
  console.log('✅ TRADING_ENABLED:', process.env.TRADING_ENABLED === '1' ? 'ENABLED' : 'DISABLED');
  console.log('✅ TRADING_BUY_ENABLED:', process.env.TRADING_BUY_ENABLED === '1' ? 'ENABLED' : 'DISABLED');
  console.log('✅ TEST_TRADE_ONCE:', process.env.TEST_TRADE_ONCE === '1' ? 'ENABLED (1 trade only)' : 'DISABLED');
  console.log('✅ BAGS_ENABLED:', process.env.BAGS_ENABLED === '1' ? 'ENABLED' : 'DISABLED');
  console.log('💰 Position Size:', process.env.TRADING_POSITION_SIZE, 'SOL');
  console.log('\n=== BUY FILTERS ===\n');
  console.log('📊 Min Quote SOL:', process.env.BUY_FILTER_MIN_QUOTE_SOL || '30');
  console.log('👤 Max Top1 %:', process.env.BUY_FILTER_MAX_TOP1_PCT || '30');
  console.log('👥 Max Top3 %:', process.env.BUY_FILTER_MAX_TOP3_PCT || '60');
  console.log('⏱️  Max Pool Age:', process.env.BUY_FILTER_MAX_POOL_AGE_SEC || '60', 'seconds');
  console.log('🔒 Mint Revoked Required:', process.env.BUY_FILTER_REQUIRE_MINT_REVOKED === '1' ? 'YES' : 'NO');
  console.log('🔒 Freeze Revoked Required:', process.env.BUY_FILTER_REQUIRE_FREEZE_REVOKED === '1' ? 'YES' : 'NO');
  console.log('🔒 Immutable Meta Required:', process.env.BUY_FILTER_REQUIRE_IMMUTABLE_META === '1' ? 'YES' : 'NO');
  console.log('🔄 Swap Activity Required:', process.env.BUY_FILTER_REQUIRE_SWAP_ACTIVITY === '1' ? 'YES' : 'NO');
}

function checkPositions() {
  console.log('\n=== ACTIVE POSITIONS ===\n');
  if (fs.existsSync(POSITIONS_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(POSITIONS_FILE, 'utf-8'));
      const positions = Object.keys(data);
      if (positions.length > 0) {
        console.log(`✅ Found ${positions.length} active position(s):`);
        positions.forEach((mint, idx) => {
          const pos = data[mint];
          console.log(`   ${idx + 1}. ${mint.slice(0, 8)}...${mint.slice(-8)}`);
          console.log(`      Amount: ${pos.amountSOL} SOL`);
          console.log(`      Entry Price: ${pos.entryPriceSol || pos.entryPrice} SOL/token`);
        });
      } else {
        console.log('⏳ No active positions yet (waiting for first buy)...');
      }
    } catch (e) {
      console.log('⚠️  Could not parse positions file');
    }
  } else {
    console.log('⏳ No active positions yet (waiting for first buy)...');
  }
}

function checkRecentLogs() {
  console.log('\n=== RECENT ACTIVITY (last 50 lines) ===\n');
  if (fs.existsSync(LOG_FILE)) {
    try {
      const lines = fs.readFileSync(LOG_FILE, 'utf-8').split('\n');
      const recent = lines.slice(-50).filter(l => l.trim());
      
      // Look for entry condition checks
      const entryChecks = recent.filter(l => 
        l.includes('Entry check') || 
        l.includes('Entry conditions') ||
        l.includes('TEST MODE') ||
        l.includes('Attempting to buy') ||
        l.includes('Bags BUY')
      );
      
      if (entryChecks.length > 0) {
        console.log('📋 Recent Entry Checks:');
        entryChecks.slice(-10).forEach(l => {
          const clean = l.replace(/.*?(\d{4}-\d{2}-\d{2}|\d{2}:\d{2}:\d{2})/, '').trim();
          if (clean) console.log(`   ${clean}`);
        });
      } else {
        console.log('⏳ No recent entry condition checks found');
      }
      
      // Look for rejections
      const rejections = recent.filter(l => 
        l.includes('Entry check failed') ||
        l.includes('❌ Entry')
      );
      
      if (rejections.length > 0) {
        console.log('\n❌ Recent Rejections:');
        rejections.slice(-5).forEach(l => {
          const clean = l.replace(/.*?(\d{4}-\d{2}-\d{2}|\d{2}:\d{2}:\d{2})/, '').trim();
          if (clean) console.log(`   ${clean}`);
        });
      }
      
      // Look for successful buys
      const buys = recent.filter(l => 
        l.includes('BUY Executed') ||
        l.includes('Bags BUY success') ||
        l.includes('Buy executed successfully')
      );
      
      if (buys.length > 0) {
        console.log('\n✅ Recent Buys:');
        buys.slice(-5).forEach(l => {
          const clean = l.replace(/.*?(\d{4}-\d{2}-\d{2}|\d{2}:\d{2}:\d{2})/, '').trim();
          if (clean) console.log(`   ${clean}`);
        });
      }
    } catch (e) {
      console.log('⚠️  Could not read log file:', e);
    }
  } else {
    console.log('⚠️  Log file not found');
  }
}

function main() {
  console.log('🤖 BOT BUY STATUS MONITOR\n');
  console.log('='.repeat(50));
  
  checkConfig();
  checkPositions();
  checkRecentLogs();
  
  console.log('\n' + '='.repeat(50));
  console.log('\n💡 TIP: Bot will automatically buy when a pool meets ALL filters.');
  console.log('   Monitor logs in real-time: tail -f logs/bot.out.log | grep -E "(Entry|BUY)"');
  console.log('\n⏳ Waiting for eligible pool...\n');
}

main();
