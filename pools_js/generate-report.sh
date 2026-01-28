#!/bin/bash

echo "========================================="
echo "Generating Gem Analysis Report"
echo "========================================="
echo ""

cd "$(dirname "$0")"

echo "Running report generator..."
npx tsx generateGemReport.ts

echo ""
echo "Report generation completed!"
