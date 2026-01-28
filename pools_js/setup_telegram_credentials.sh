#!/usr/bin/env bash
# Script to setup Telegram MTProto credentials for Community Quality V2

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${ENV_FILE:-all-dex.env}"

echo "=========================================="
echo "Telegram MTProto Credentials Setup"
echo "=========================================="
echo ""
echo "To get your credentials:"
echo "1. Go to https://my.telegram.org/apps"
echo "2. Log in with your phone number"
echo "3. Create a new application (if needed)"
echo "4. Copy your API ID and API Hash"
echo ""
echo "=========================================="
echo ""

# Read API ID
read -p "Enter your Telegram API ID: " API_ID
if [[ -z "${API_ID}" ]]; then
  echo "❌ API ID cannot be empty"
  exit 1
fi

# Read API Hash
read -p "Enter your Telegram API Hash: " API_HASH
if [[ -z "${API_HASH}" ]]; then
  echo "❌ API Hash cannot be empty"
  exit 1
fi

# Read Phone Number
read -p "Enter your phone number (with country code, e.g., +1234567890): " PHONE_NUMBER
if [[ -z "${PHONE_NUMBER}" ]]; then
  echo "❌ Phone number cannot be empty"
  exit 1
fi

# Read Session Path (optional)
read -p "Enter session path (default: ./telegram_session): " SESSION_PATH
SESSION_PATH="${SESSION_PATH:-./telegram_session}"

echo ""
echo "=========================================="
echo "Updating ${ENV_FILE}..."
echo "=========================================="

# Remove old Telegram MTProto settings if they exist
sed -i.bak '/^## Telegram MTProto Client API/,/^TELEGRAM_SESSION_PATH=/d' "${ENV_FILE}" 2>/dev/null || true

# Add new credentials
cat >> "${ENV_FILE}" << EOF

## Telegram MTProto Client API (for Community Quality V2)
## Get credentials from: https://my.telegram.org/apps
TELEGRAM_API_ID=${API_ID}
TELEGRAM_API_HASH=${API_HASH}
TELEGRAM_PHONE_NUMBER=${PHONE_NUMBER}
TELEGRAM_SESSION_PATH=${SESSION_PATH}
EOF

echo "✅ Credentials added to ${ENV_FILE}"
echo ""
echo "Next steps:"
echo "1. Restart the bot to apply changes"
echo "2. On first run, check your phone for authentication code"
echo "3. Session will be saved to ${SESSION_PATH}/${PHONE_NUMBER}.session"
echo ""
