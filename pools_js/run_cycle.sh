#!/bin/bash
set -e

echo "========================================="
echo "Collect new pools → confirm cycle"
echo "========================================="

cd "$(dirname "$0")"

echo "Collecting new pools via npm run dev (keep bot running)"
echo "→ Run this script in a separate terminal while the bot is collecting alerts."
echo ""
echo "Waiting 30 minutes before running confirmation check..."
sleep 1800

echo ""
echo "Now re-checking tracked gems for Dashboard channel (-1003502670290)..."
./check-gems.sh -1003502670290

echo ""
echo "Cycle complete. Any confirmed gems have been posted to Smart_money_channel_id=${SMART_MONEY_CHANNEL_ID:-'-1003627676906'}."
