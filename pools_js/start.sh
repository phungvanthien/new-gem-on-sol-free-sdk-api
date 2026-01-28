#!/bin/bash

echo "========================================"
echo "Starting Solana New Pools Watcher"
echo "========================================"
echo ""

cd "$(dirname "$0")"

# Check if .env file exists
if [ ! -f .env ]; then
    echo "ERROR: .env file not found!"
    echo "Please copy env.example to .env and fill in your credentials."
    exit 1
fi

# Check if BOT_TOKEN and CHANNEL_ID are set (not using example values)
if grep -q "BOT_TOKEN=123456789" .env; then
    echo "WARNING: BOT_TOKEN still has example value!"
    echo "Please update BOT_TOKEN in .env file with your real Telegram bot token."
    echo ""
fi

if grep -q "CHANNEL_ID=-1001234567890" .env; then
    echo "WARNING: CHANNEL_ID still has example value!"
    echo "Please update CHANNEL_ID in .env file with your real Telegram channel ID."
    echo ""
fi

echo "Starting application..."
echo ""

npm run dev
