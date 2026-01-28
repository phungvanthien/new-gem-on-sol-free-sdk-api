#!/bin/bash

echo "========================================="
echo "Checking All Tracked Gems"
echo "========================================="
echo ""

cd "$(dirname "$0")"

echo "Running manual gem check..."
npx tsx checkTrackedGems.ts

echo ""
echo "Check completed!"
