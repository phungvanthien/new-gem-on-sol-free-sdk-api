# Community Quality V2 Setup Guide

## Overview

The Community Quality & Coordination module (V2) analyzes Telegram channels/groups to evaluate token community quality. It uses Telegram Client API (MTProto) via a user account to read public channels/groups.

## Features

- **Voice Chat Activity** (0-3 points): Detects daily/weekly voice chat sessions
- **Raiding Coordination** (0-3 points): Analyzes organized raid messages with Twitter links
- **Meme Culture Strength** (0-2 points): Evaluates meme content and inside jokes
- **Organic Holder Advocacy** (0-1 point): Checks if non-admin users actively promote
- **Price-Only Chat Penalty** (0-1 point): Penalizes communities dominated by price talk

**Total: 10 points**

## Installation

### 1. Install gramjs (Telegram MTProto Client)

```bash
npm install telegram
```

Or using yarn:

```bash
yarn add telegram
```

### 2. Get Telegram API Credentials

1. Go to https://my.telegram.org/apps
2. Log in with your phone number
3. Create a new application
4. Copy:
   - **API ID** (e.g., `12345678`)
   - **API Hash** (e.g., `abcdef1234567890abcdef1234567890`)

### 3. Configure Environment Variables

Add to your `.env` or `all-dex.env`:

```bash
# Telegram MTProto Client API (for Community Quality V2)
TELEGRAM_API_ID=12345678
TELEGRAM_API_HASH=abcdef1234567890abcdef1234567890
TELEGRAM_PHONE_NUMBER=+1234567890
TELEGRAM_SESSION_PATH=./telegram_session
```

**Note:** 
- `TELEGRAM_PHONE_NUMBER` should include country code (e.g., `+1234567890`)
- `TELEGRAM_SESSION_PATH` is optional (defaults to `./telegram_session`)

### 4. First-Time Authentication

On first run, the bot will:
1. Send a verification code to your phone
2. You'll need to manually authenticate (one-time setup)
3. Session will be saved to `telegram_session/{phoneNumber}.session`

**TODO:** Implement automatic code input or provide a setup script for first-time authentication.

## How It Works

1. **Find Telegram Channel**: 
   - Queries Bags API for token launch info
   - Extracts Telegram username from social links
   - Falls back to token metadata (if available)

2. **Fetch Telegram Data**:
   - Connects to Telegram using MTProto client
   - Fetches last 100 messages from the channel/group
   - Gets member count and participant info
   - Detects voice chat sessions

3. **Score Community Quality**:
   - Analyzes messages for raid coordination
   - Checks for meme culture and organic advocacy
   - Evaluates price talk ratio
   - Calculates final score (0-10 points)

## Integration

The module is automatically integrated into GemScore Engine V2:

```typescript
// In gemScoreEngineV2.ts
import { analyzeCommunityQualityV2 } from "./scoringV2/communityQualityV2.js";

// Module [9] Community Quality & Coordination (10 points)
const communityResult = await analyzeCommunityQualityV2(
  connection,
  tokenMint,
  tokenName,
  tokenSymbol,
  poolCreationTime,
  runRpc
);
```

## Verdicts

- **strong_social_momentum** (8-10 points): Active community with daily voice chats and organized raids
- **organic_early** (6-7 points): Good community engagement with some coordination
- **artificial** (3-5 points): Weak community, mostly price-focused
- **dead** (0-2 points): No community or mercenary price-shilling

## Limitations

- **Only Public Channels/Groups**: Cannot access private channels or groups
- **Requires User Account**: Must use a real Telegram user account (not bot)
- **Rate Limits**: Telegram API has rate limits (typically 20 requests/second)
- **First-Time Auth**: Requires manual authentication on first run

## Troubleshooting

### "gramjs library not installed"
```bash
npm install telegram
```

### "Telegram MTProto credentials not configured"
Add `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, and `TELEGRAM_PHONE_NUMBER` to your `.env` file.

### "Could not get participant count"
The bot may not have permission to view participant counts. This is normal for some channels.

### "Please check your phone for the authentication code"
First-time setup requires manual authentication. The code will be sent to your phone number.

## Future Improvements

- [ ] Automatic code input for first-time authentication
- [ ] Cache Telegram data to reduce API calls
- [ ] Support for multiple Telegram accounts (load balancing)
- [ ] Voice chat session detection improvements
- [ ] Admin status detection for better organic advocacy scoring
