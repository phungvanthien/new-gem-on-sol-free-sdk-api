# 📊 COMPREHENSIVE PROJECT REPORT: GEM HUNTING BOT

## 🎯 PROJECT OVERVIEW

**Project Name:** Solana Gem Hunting & Auto-Trading Bot  
**Purpose:** Automatically detect, analyze, and trade newly created tokens on Solana DEXes  
**Language:** TypeScript (Node.js)  
**Blockchain:** Solana Mainnet  
**Version:** 2.0 (with GemScore Engine V2 and Enhanced UX)

---

## 🚀 MAIN FEATURES

### 1. **Real-time Pool Monitoring**

**Description:** Bot monitors Solana DEXes to detect newly created pools

**Supported DEXes:**
- **Raydium:** AMM, CLMM, CPMM, Launchpad
- **Meteora:** AMM, DLMM, DAMM V2, DBC (Dynamic Bonding Curve)
- **Orca:** Whirlpool
- **Pump.fun:** Launchpad meme token
- **PumpSwap:** AMM
- **Moonit:** Launchpad
- **Heaven:** Launchpad
- **Sugar:** Launchpad
- **Boop.fun:** Launchpad

**Detection Mechanism:**
- **WebSocket Subscriptions:** Subscribe to each DEX program logs to receive real-time notifications
- **HTTP Polling:** Fallback when WebSocket is rate limited (429)
- **Transaction Parsing:** Analyze transaction logs to find `initialize`, `create`, `Initialize` events

**Related Files:**
- `pools_js/index.ts` (lines 400-647)
- `pools_js/services/solanaSubscriptionService.ts`

---

### 2. **Gem Score Engine**

**Description:** Multi-module scoring system to evaluate tokens from 0-100 points

**Two Engine Versions Available:**

#### **GemScore Engine V1 (Legacy - 100 points)**

**Scoring Modules:**

##### 🛡️ **Anti-Rug & Safety (20 points)**
- LP Burned: 8 points
- Mint Authority Revoked: 4 points
- Freeze Authority Revoked: 4 points
- Holder Distribution: 4 points
- Dev Allocation & Top 10: Red flags only (scored in Tokenomics)

**File:** `pools_js/antiRugScoring.ts`

##### 🎭 **Meme Strength & Narrative (12 points)**
- Launch Source (meme-native platforms): 3 points
- Narrative Fit (AI, PolitiFi, Animal, Slang): 5 points
- Early Viral Signals: 4 points

**File:** `pools_js/memeStrengthScoring.ts`

##### 📈 **Early Traction (15 points)**
- Holder Growth Rate: 3 points
- Transaction Velocity: 3 points
- Unique Buyer Count: 2 points
- Volume Acceleration: 2 points
- Wallet Age Distribution: 2 points
- Early Adopter Activity: 3 points

**File:** `pools_js/earlyTractionScoring.ts`

##### 💰 **Liquidity & Volume (15 points)**
- Initial Liquidity Size: 6 points
- Volume Growth: 5 points
- Buy/Sell Ratio: 3 points
- Slippage Stability: 1 point

**File:** `pools_js/liquidityVolumeScoring.ts`

##### 🧠 **Dev & Deployer Behavior (15 points)**
- Deployer History (wallet age, previous deploys): 5 points
- Early Dumps Detection: 4 points
- Smart Money Signals: 4 points
- Re-buy Behavior: 2 points

**File:** `pools_js/deployerSmartMoneyScoring.ts`, `pools_js/devBehaviorScoring.ts`

##### 👥 **Community Quality (10 points)**
- Voice Chat Activity: 2 points
- Raiding Coordination: 2 points
- Meme Culture Strength: 2 points
- Organic Holder Advocacy: 1 point
- Price-Only Chat Penalty: 1 point
- Telegram Growth: 2 points (merged from Social Momentum)

**File:** `pools_js/communityQualityScoring.ts`

##### ⚖️ **Tokenomics & Distribution (8 points)**
- Supply Distribution (Dev + Top 10): 4 points
- Lock & Vesting: 2 points
- Airdrop Fairness: 2 points

**File:** `pools_js/tokenomicsScoring.ts`

**Verdict Logic:**
- **REJECT:** Anti-Rug < 8 points
- **IGNORE:** Total < 40 points
- **WATCH:** 40-60 points
- **SPECULATIVE BUY:** 60-75 points
- **STRONG BUY:** ≥ 75 points

**File:** `pools_js/gemScoreEngine.ts`

---

#### **GemScore Engine V2 (Enhanced - 100 points)**

**New Architecture:** 8 specialized modules with play style classification and risk profiling

**Scoring Modules:**

##### 🛡️ **Anti-Rug Safety V2 (25 points)**
- LP Burned/Locked: 10 points
- Mint Authority Revoked: 5 points
- Freeze Authority Revoked: 5 points
- Dev Allocation: 3 points
- Top 10 Holder Concentration: 2 points

**File:** `pools_js/scoringV2/antiRugV2.ts`

##### 👥 **First Buyers Quality (15 points)** ⭐ NEW
- Wallet Age Analysis: 5 points
- Buy Spacing: 5 points
- Bundled Transactions Detection: 3 points
- Reused Funding Detection: 2 points

**File:** `pools_js/scoringV2/firstBuyersScore.ts`

##### 📈 **Early Traction V2 (15 points)**
- Volume/Market Cap Ratio: 5 points
- Holder Growth Rate: 4 points
- Transaction Velocity: 3 points
- Unique Buyer Count: 2 points
- Wash Trading Detection: 1 point

**File:** `pools_js/scoringV2/earlyTractionV2.ts`

##### 📊 **Holder Curve Shape (10 points)** ⭐ NEW
- Organic Growth Detection: 5 points
- Spiky vs Fake Patterns: 3 points
- Growth Acceleration: 2 points

**File:** `pools_js/scoringV2/holderCurveScore.ts`

##### 🤖 **Sniper & Bot Risk (10 points)** ⭐ NEW
- Same-Slot Buy Detection: 4 points
- Identical Amount Detection: 3 points
- Fast In-Fast Out Behavior: 3 points

**File:** `pools_js/scoringV2/sniperRiskScore.ts`

##### 🧠 **Dev Reputation (10 points)**
- Deployer Wallet Age: 4 points
- Previous Launches: 3 points
- Success Ratio: 3 points

**File:** `pools_js/scoringV2/devReputationScore.ts`

##### 🚪 **Exit Liquidity Safety (8 points)** ⭐ NEW
- Swap Route Availability: 3 points
- Liquidity Depth: 3 points
- Slippage Simulation: 2 points

**File:** `pools_js/scoringV2/exitSafetyScore.ts`

##### 🎭 **Narrative & Meme V2 (7 points)**
- Meme Pattern Detection: 3 points
- Naming Quality: 2 points
- Launch Source: 2 points

**File:** `pools_js/scoringV2/narrativeScoreV2.ts`

**Play Style Classification:**
- **SCALP_MEME:** High first buyers quality + low sniper risk (quick in/out)
- **MOMENTUM:** Strong early traction + organic holder growth
- **SMART_MONEY:** Good dev reputation + quality first buyers
- **AVOID:** Anti-rug fails or low total score

**Risk Profile:**
- **LOW:** All critical metrics good (anti-rug ≥20, sniper risk ≥8, dev rep ≥7, exit safety ≥6)
- **MEDIUM:** Mixed signals
- **HIGH:** Low anti-rug (<15), high sniper risk (<5), or low dev reputation (<4)

**File:** `pools_js/gemScoreEngineV2.ts`

**Configuration:**
- Set `USE_GEMSCORE_V2=1` in `all-dex.env` to enable V2
- Default: V1 (`USE_GEMSCORE_V2=0`)

---

### 3. **Daily Token Selector**

**Description:** Intelligent daily investment management system

**Features:**
- **Daily Limits:** Configurable max trades per day (default: 4)
- **Position Sizing:** Configurable position size per token (default: 0.0625 SOL)
- **Adjusted Scoring:** Calculates adjusted score accounting for missing API data
- **Data Completeness:** Tracks how complete the scoring data is (0-1)
- **Top N Selection:** Automatically selects top N tokens based on adjusted scores
- **Daily Reset:** Automatically resets counters at midnight

**How It Works:**
1. All scored tokens are added as candidates
2. System calculates `adjustedScore = rawScore * dataCompleteness`
3. System ranks candidates by adjusted score
4. Only top N tokens (where N = `DAILY_MAX_TRADES`) are eligible for trading
5. Once a token is bought, it's marked and removed from selection

**Configuration:**
- `DAILY_MAX_TRADES=4` - Maximum tokens to buy per day
- `DAILY_POSITION_SIZE=0.0625` - SOL amount per token

**File:** `pools_js/dailyTokenSelector.ts`

---

### 4. **Enhanced Telegram Alert System**

**Description:** Multiple alert formats optimized for different use cases

#### **4.1. Legacy Format (Original)**
- Basic token information
- Gem Score breakdown
- Risk indicators

#### **4.2. UX-Optimized Format V1**
- Mobile-first design
- Information hierarchy (4 layers)
- Color-coded verdicts (🟢🟡🔴)
- Quick scan format

**File:** `pools_js/telegramAlertFormatter.ts`

#### **4.3. UX-Optimized Format V2** ⭐ NEW

**Enhanced Features:**
- **Archetype Classification:** CULT_MEME, SHORT_LIVED_MEME, FARM_TOKEN, POTENTIAL_GEM, DEAD_ON_ARRIVAL
- **Sniper Window:** Optimal entry window (0-3m / 3-7m / SKIP)
- **Expected Outcome:** Base/Bull/Failure scenarios based on score
- **Entry Notes:** Actionable entry conditions
- **Exit Signals:** Clear exit triggers based on risk profile
- **Why Section:** Top 3 decisive factors
- **Play Style:** SCALP, SWING, HOLD, AVOID
- **Exit Risk:** LOW, MEDIUM, HIGH

**Alert Structure:**
```
🚨 GEM SCORE v2 ALERT

TokenName (SYMBOL)
Source: DEX | ⏱ Age: Xm | Archetype: TYPE

🟢 BUY — Score/100
🎯 Play Style: SCALP
🟢 Exit Risk: LOW
📉 Confidence: high

--------------------------------
⏱ SNIPER WINDOW
Optimal Entry Window: 0–3m

--------------------------------
📈 EXPECTED OUTCOME
Expected Move:
• Base: 1.5–2x
• Bull: 3–5x
• Failure: -70%

--------------------------------
🧠 WHY THIS SCORE
• Strong safety fundamentals
• Strong early traction
• Quality first buyers

--------------------------------
📍 ENTRY NOTES
• Smart money buying early
• Reputable deployer
• Organic holder growth

--------------------------------
🚪 EXIT SIGNALS
• Price drops 30% from entry
• Top holder sells >20%
• Take profit at 2-3x

--------------------------------
📊 MARKET
• Price: $X.XXXXXX
• MC: $X,XXX
• Liquidity: X.X SOL
• Supply: X.XXB

--------------------------------
🛡️ SAFETY
Mint Authority: ✅
Freeze Authority: ✅
LP Burned: ✅ Yes
Top Holders: X.X%

--------------------------------
📈 SCORE BREAKDOWN
🛡 Anti-Rug: X/25
👥 First Buyers: X/15
📈 Traction: X/15
📊 Holder Curve: X/10
🤖 Sniper Risk: X/10
🧠 Dev: X/10
🚪 Exit Safety: X/8
🎭 Narrative: X/7

--------------------------------
🚩 RED FLAGS
• FLAG_1
• FLAG_2

--------------------------------
👥 COMMUNITY VERDICT
Strong meme narrative

--------------------------------
🔗 Birdeye | Dexscreener | Solscan | RugCheck
```

**Configuration:**
- `USE_UX_ALERT_FORMAT_V2=1` - Enable V2 format (recommended)
- `USE_UX_ALERT_FORMAT=1` - Enable V1 format
- Default: Legacy format

**Files:**
- `pools_js/telegramAlertFormatterV2.ts`
- `pools_js/index.ts` (lines 2287-2350)

---

### 5. **Smart Money Alerts**

**Description:** Dedicated alerts for high-quality tokens

**Features:**
- Sends alerts to separate channel (`SMARTMONEY_CHANNEL_ID`)
- Only triggers for top-ranked tokens
- Includes V2 play style and risk profile
- Daily tracking to prevent duplicates

**Configuration:**
- `SMARTMONEY_CHANNEL_ID=-1003668118698` - Smart Money channel ID

**File:** `pools_js/index.ts` (lines 3401-3419)

---

### 6. **Auto-Trading System**

#### 6.1. **Auto-Buy**

**Buy Conditions:**
- Gem Score ≥ 40 points (WATCH or higher)
- Anti-Rug Score ≥ 8 points
- Pool age < 5 minutes
- Liquidity ≥ 5 SOL
- Top 1 holder < 50%
- Top 3 holders < 80%
- Sellable (pre-check sell route)
- **Daily limit not exceeded** (via Daily Token Selector)
- **Token is in top N candidates** (where N = `DAILY_MAX_TRADES`)

**Buy Process (Priority Order):**
1. **Bags API** (Priority #1) - Using Bags SDK
2. **Vendor-solana-trade** (Priority #2) - Direct swap through original pool
3. **Jupiter API** (Priority #3) - Fallback routing
4. **GMGN Router** (Optional) - If API key available

**File:** `pools_js/index.ts` (lines 2562-3176)

#### 6.2. **Auto-Sell**

**Sell Strategies:**
- **Ladder Sells:** Sell at multiples (2x: 50%, 3x: 25%, 4x: 25%, 5x: 100%)
- **Trailing Stop:** Sell all if drops >25% from peak
- **Volume Spike Detection:** Sell all if volume increases ≥3x baseline
- **Holders Drop Detection:** Sell all if holder count decreases ≥20%

**Sell Process (Priority Order):**
1. **Bags API** (Priority #1)
2. **Direct Swap** (Priority #2) - Through original pool if available
3. **Jupiter API** (Priority #3) - Fallback

**File:** `pools_js/index.ts` (lines 3360-3920)

#### 6.3. **Position Monitoring**

**Features:**
- Real-time balance tracking (WebSocket subscriptions)
- Price monitoring (Jupiter quote API)
- PnL calculation
- Portfolio reports

**File:** `pools_js/index.ts` (lines 4021-4168, 4735-4846)

---

## 🔄 EXECUTION WORKFLOW

### **Phase 1: Pool Detection**

```
1. Bot starts → Subscribe WebSocket to DEX programs
   └─> Or use HTTP Polling (if USE_POLLING=1)

2. When new transaction occurs:
   └─> Parse logs to find "initialize", "create", "Initialize"
   └─> Extract tokenA, tokenB, amounts from postTokenBalances
   └─> Extract pool address from transaction accounts

3. Create TokenData object:
   └─> TokenA (base token - new token)
   └─> TokenB (quote token - usually SOL)
   └─> Source (DEX name)
   └─> BlockTime (timestamp)
   └─> PoolAddress
```

**File:** `pools_js/index.ts` (lines 559-647)

---

### **Phase 2: Data Collection**

```
1. fetchBaseInfo() is called:
   ├─> fetchTokenSupply() - Get total supply
   ├─> fetchTopHolders() - Get top 6 holders + balances
   ├─> fetchTokenCreators() - Get creator info from Bags API
   ├─> fetchTokenLaunchInfo() - Get metadata (name, symbol, image, social)
   └─> fetchSocialStats() - Get follower counts (GitHub/X)

2. Scoring modules (run in parallel with timeout):
   ├─> fetchAntiRugScore() - Anti-rug analysis
   ├─> fetchMemeStrengthScore() - Meme strength
   ├─> fetchEarlyTractionScore() - Early traction
   ├─> fetchCommunityQualityScore() - Community quality
   ├─> fetchDeployerSmartMoneyScore() - Deployer analysis
   └─> fetchGemScore() OR fetchGemScoreV2() - Final aggregated score
       └─> Add candidate to Daily Token Selector
```

**File:** `pools_js/index.ts` (lines 1661-1966)

---

### **Phase 3: Alert Generation**

```
1. Build Telegram message:
   ├─> Check USE_UX_ALERT_FORMAT_V2
   │   ├─> If enabled: Use formatTelegramAlertV2()
   │   │   ├─> Convert to GemScoreV2Extended
   │   │   ├─> Calculate sniper window
   │   │   ├─> Calculate expected outcome
   │   │   └─> Format with archetype, entry/exit signals
   │   └─> Else: Use formatTelegramAlert() or legacy format
   │
   ├─> Token info (name, symbol, price, market cap)
   ├─> Token launch info (metadata, social links)
   ├─> Token creators (with links)
   ├─> Top holders (with balances)
   ├─> Gem Score breakdown (with icons)
   └─> Risks section (mint/freeze authority, mutable metadata)

2. Send to channel:
   └─> CHANNEL_ID (main alerts)
   └─> DASHBOARD_CHANNEL_ID (trading notifications)
   └─> SMARTMONEY_CHANNEL_ID (top tokens only)

3. Check if token qualifies for Smart Money alert:
   └─> If in top N candidates → Send to Smart Money channel
```

**File:** `pools_js/index.ts` (lines 2067-2350, 3401-3419)

---

### **Phase 4: Auto-Trading (If enabled)**

```
1. checkAndExecuteTrade() is called:
   ├─> Check Daily Token Selector:
   │   ├─> Can buy more today? (dailyTrades < maxDailyTrades)
   │   └─> Is token in top N candidates?
   │
   ├─> checkEntryConditions() - Check filters
   │   ├─> Gem Score ≥ 40
   │   ├─> Anti-Rug ≥ 8
   │   ├─> Pool age < 5 minutes
   │   ├─> Liquidity ≥ 5 SOL
   │   └─> Pre-check sell route
   │
   └─> executeBuy() - Execute buy
       ├─> Try Bags API (Priority #1)
       ├─> Try Vendor-solana-trade (Priority #2)
       ├─> Try Jupiter API (Priority #3)
       └─> Try GMGN (Optional)

2. Store position:
   └─> activePositions.set() - Save entry price, pool address
   └─> dailyTokenSelector.markAsBought() - Mark as bought
   └─> Subscribe real-time balance tracking

3. Monitor positions (runs periodically):
   ├─> Check price multiples (2x, 3x, 4x, 5x)
   ├─> Check trailing stop
   ├─> Check volume spike
   ├─> Check holders drop
   └─> Execute sells when conditions are met
```

**File:** `pools_js/index.ts` (lines 3178-4168)

---

## 🔌 APIs & SDKs USED

### **1. Solana RPC (Blockchain Data)**

**Provider:** Helius (current)
- **Endpoint:** `https://mainnet.helius-rpc.com/?api-key=...`
- **WebSocket:** `wss://mainnet.helius-rpc.com/?api-key=...`
- **Rate Limit:** 10 RPS (Requests Per Second)

**Purpose:**
- Get transaction data
- Get account info (token supply, balances)
- Get token holders (getTokenLargestAccounts)
- Subscribe WebSocket for real-time updates
- Get token metadata (getProgramAccounts)

**SDK:** `@solana/web3.js`

**File:** `pools_js/index.ts` (lines 70-84)

---

### **2. Bags SDK (@bagsfm/bags-sdk)**

**Purpose:**
- **Token Creators:** Get creator wallets info, social links
- **Trade Quotes:** Get swap quotes
- **Create Swap Transactions:** Create transaction to swap
- **Token Launch Info:** Get metadata, images, social links

**API Endpoints used:**
- `sdk.state.getTokenCreators(tokenMint)` - Get creators
- `sdk.state.getLaunchInfo(tokenMint)` - Get launch info
- `sdk.trade.getQuote()` - Get quote
- `sdk.trade.createSwapTransaction()` - Create swap tx

**API Key:** `BAGS_API_KEY` (required)

**Files:** 
- `pools_js/integrations/bags.ts`
- `pools_js/index.ts` (lines 904-1063, 2585-2640)

**Status:** ✅ Currently in use (has API key)

---

### **3. Jupiter API (DEX Aggregator)**

**Endpoints:**
- **Quote API:** `https://quote-api.jup.ag/v6/quote`
- **Lite Quote API:** `https://lite-api.jup.ag/swap/v1/quote`
- **Swap API:** `https://quote-api.jup.ag/v6/swap`
- **Price API:** `https://price.jup.ag/v4/price`

**Purpose:**
- **Trading:** Fallback when Bags/vendor-solana-trade unavailable
- **Price Lookup:** Get current token price
- **Route Discovery:** Find best route to swap

**File:** `pools_js/index.ts` (lines 2756-3110, 3191-3238)

**Status:** ✅ Currently in use (public API, no key required)

---

### **4. GMGN Router API (Optional)**

**Endpoints:**
- `https://gmgn.ai/defi/router/v1/sol/tx/get_swap_route`
- `https://gmgn.ai/txproxy/v1/send_transaction`
- `https://gmgn.ai/defi/router/v1/sol/tx/get_transaction_status`

**Purpose:**
- **Anti-MEV Trading:** Protect against MEV bots
- **Swap Routing:** Alternative swap route

**API Key:** `GMGN_ROUTE_KEY` (optional)

**File:** `pools_js/integrations/gmgn.ts`

**Status:** ⚠️ Code exists but not enabled (GMGN_ENABLED=0)

---

### **5. CoinGecko API**

**Endpoint:** `https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd`

**Purpose:**
- Get SOL/USD price to calculate market cap and USD value

**SDK:** `coingecko-api-v3`

**File:** `pools_js/index.ts` (lines 108-132)

**Status:** ✅ Currently in use (free tier, has rate limit)

---

### **6. DexScreener API**

**Endpoint:** `https://api.dexscreener.com/latest/dex/tokens/{mint}`

**Purpose:**
- Get 24h, 6h, 1h volume
- Get pair information
- Check liquidity

**File:** `pools_js/index.ts` (lines 3924-3950)

**Status:** ✅ Currently in use (public API, no key required)

---

### **7. Birdeye API (Optional)**

**Endpoints:**
- `https://public-api.birdeye.so/defi/price?address={mint}`
- `https://public-api.birdeye.so/v1/token/overview?address={mint}`

**Purpose:**
- Get token price (fallback when Jupiter unavailable)
- Get ATH price

**API Key:** `BIRDEYE_API_KEY` (optional)

**File:** `pools_js/index.ts` (lines 3254-3266)

**Status:** ⚠️ Code exists but no API key

---

### **8. Telegram Bot API**

**SDK:** `telegraf`

**Purpose:**
- Send alerts about new pools
- Send trading notifications
- Portfolio reports

**File:** `pools_js/index.ts` (lines 90, 2187-2196)

**Status:** ✅ Currently in use (has BOT_TOKEN)

---

### **9. Vendor-solana-trade SDK**

**Package:** Local vendor library (not an npm package)

**Purpose:**
- Direct swap through original pool (not through aggregator)
- Support 15+ DEXes
- MEV protection (Jito, Nozomi, Astralane)

**Supported DEXes:**
- Pump.fun, PumpSwap
- Raydium (AMM/CLMM/CPMM/Launchpad)
- Meteora (DLMM/DAMM/DBC)
- Orca Whirlpool
- Moonit, Heaven, Sugar, Boop.fun

**File:** `pools_js/dex_swap/vendor_solana_trade.ts`

**Status:** ✅ Currently in use

---

### **10. DEX Native SDKs**

**SDKs used:**
- `@raydium-io/raydium-sdk-v2` - Raydium swaps
- `@meteora-ag/dlmm` - Meteora DLMM
- `@meteora-ag/dynamic-amm-sdk` - Meteora DAMM
- `@meteora-ag/dynamic-bonding-curve-sdk` - Meteora DBC
- `@orca-so/whirlpools-sdk` - Orca Whirlpool
- `@pump-fun/pump-sdk` - Pump.fun
- `@pump-fun/pump-swap-sdk` - PumpSwap
- `@moonit/sdk` - Moonit
- `sugar-money` - Sugar
- `cook-sdk` - Boop.fun

**Purpose:**
- Direct swap through original pool (better than aggregator for speed and cost)

**Files:** `pools_js/dex_swap/dispatcher.ts`, `pools_js/dex_swap/meteora.ts`, `pools_js/dex_swap/orca.ts`

**Status:** ✅ Currently in use

---

## ❌ APIs NOT ACCESSIBLE (NO COST/API KEY)

### **1. Telegram API (for Community Quality Scoring)**

**Purpose:**
- Get member count, message count
- Analyze message content (raiding, meme culture, price talk)
- Get voice chat events
- Calculate unique sender ratio

**Affected Modules:**
- `Community Quality Scoring` (10 points in V1)
  - Voice Chat Activity: 0 points (no data)
  - Raiding Coordination: 0 points (no data)
  - Meme Culture Strength: 0 points (no data)
  - Organic Holder Advocacy: 0 points (no data)
  - Price-Only Chat Penalty: 0 points (no data)
  - Telegram Growth: 0 points (no data)

**Current Solution:**
- Return 0 points with message "requires Telegram API access"
- Placeholder logic to prevent crashes
- Daily Token Selector adjusts scores for missing data

**Files:** 
- `pools_js/communityQualityScoring.ts` (lines 141-365)
- `pools_js/socialMomentumVelocity.ts` (lines 164-210)

**Estimated Cost:**
- Telegram Bot API: Free (but bot needs to be added to group)
- Telegram Client API (MTProto): Requires account, may be rate limited

---

### **2. Twitter/X API (for Social Momentum)**

**Purpose:**
- Get follower counts of creators
- Analyze mentions, hashtags
- Detect raiding coordination
- Social engagement metrics

**Affected Modules:**
- `Social Momentum Velocity` - Twitter/X data unavailable
- `Community Quality` - Raiding coordination from Twitter unavailable

**Current Solution:**
- Web scraping X.com (unstable, may be blocked)
- Return 0 points
- Daily Token Selector adjusts scores for missing data

**File:** `pools_js/index.ts` (lines 852-902)

**Estimated Cost:**
- Twitter API v2: $100-5000/month (depending on tier)
- X API Basic: $100/month
- X API Pro: $5000/month

---

### **3. Birdeye API (Optional - code exists)**

**Purpose:**
- Get more accurate token price
- Get ATH price
- Token analytics

**Current Solution:**
- Fallback to Jupiter price API
- Not required

**File:** `pools_js/index.ts` (lines 3254-3266)

**Estimated Cost:**
- Birdeye API: $99-999/month (depending on tier)

---

### **4. GMGN Router API (Optional - code exists)**

**Purpose:**
- Anti-MEV trading
- Alternative swap route

**Current Solution:**
- Disabled (GMGN_ENABLED=0)
- Fallback to Jupiter

**File:** `pools_js/integrations/gmgn.ts`

**Estimated Cost:**
- GMGN Router: Requires xRouteKey (may be free or paid)

---

### **5. LunarCrush / Social Analytics APIs**

**Purpose:**
- Social sentiment analysis
- Engagement metrics
- Influencer tracking

**Status:** ❌ Not implemented

**Estimated Cost:**
- LunarCrush: $99-999/month

---

## 📁 FILE STRUCTURE

```
pools_js/
├── index.ts                    # Main bot logic, pool monitoring, trading
├── gemScoreEngine.ts          # V1: Aggregates all scoring modules
├── gemScoreEngineV2.ts        # V2: Enhanced engine with play style
├── antiRugScoring.ts          # V1: Anti-rug module (20 points)
├── memeStrengthScoring.ts     # V1: Meme strength module (12 points)
├── earlyTractionScoring.ts    # V1: Early traction module (15 points)
├── liquidityVolumeScoring.ts  # V1: Liquidity module (15 points)
├── devBehaviorScoring.ts      # V1: Dev behavior module
├── deployerSmartMoneyScoring.ts # V1: Deployer analysis module
├── communityQualityScoring.ts # V1: Community quality module (10 points)
├── tokenomicsScoring.ts       # V1: Tokenomics module (8 points)
├── socialMomentumVelocity.ts   # V1: Social momentum (merged into Community Quality)
├── dailyTokenSelector.ts       # Daily investment management
├── telegramAlertFormatter.ts  # UX Alert Format V1
├── telegramAlertFormatterV2.ts # UX Alert Format V2 (Enhanced)
├── scoringV2/                  # V2 Scoring Modules
│   ├── antiRugV2.ts           # Anti-Rug Safety (25 points)
│   ├── firstBuyersScore.ts    # First Buyers Quality (15 points)
│   ├── earlyTractionV2.ts     # Early Traction (15 points)
│   ├── holderCurveScore.ts    # Holder Curve (10 points)
│   ├── sniperRiskScore.ts     # Sniper Risk (10 points)
│   ├── devReputationScore.ts  # Dev Reputation (10 points)
│   ├── exitSafetyScore.ts    # Exit Safety (8 points)
│   ├── narrativeScoreV2.ts    # Narrative (7 points)
│   └── adapter.ts             # V2 to Telegram adapter
├── integrations/
│   ├── bags.ts                # Bags SDK integration
│   └── gmgn.ts                # GMGN API integration
├── dex_swap/
│   ├── dispatcher.ts          # DEX swap dispatcher
│   ├── meteora.ts             # Meteora SDK wrapper
│   ├── orca.ts                # Orca SDK wrapper
│   └── vendor_solana_trade.ts  # Vendor-solana-trade wrapper
├── services/
│   └── solanaSubscriptionService.ts # Real-time balance tracking
├── utils.ts                   # Utilities, config
└── package.json               # Dependencies
```

---

## 🔧 CONFIGURATION (ENVIRONMENT VARIABLES)

### **Required:**
- `BOT_TOKEN` - Telegram bot token
- `CHANNEL_ID` - Main channel ID
- `RPC_CONNECTION` - Solana RPC endpoint
- `WSS_CONNECTION` - WebSocket endpoint

### **Trading:**
- `TRADING_ENABLED` - Enable auto-trading (0/1)
- `TRADING_PRIVATE_KEY` - Trading wallet private key
- `DAILY_MAX_TRADES` - Max tokens to buy per day (default: 4)
- `DAILY_POSITION_SIZE` - SOL amount per token (default: 0.0625)

### **Scoring:**
- `USE_GEMSCORE_V2` - Use V2 engine (0/1, default: 0)

### **Alerts:**
- `USE_UX_ALERT_FORMAT` - Use UX format V1 (0/1, default: 0)
- `USE_UX_ALERT_FORMAT_V2` - Use UX format V2 (0/1, default: 1)
- `DASHBOARD_CHANNEL_ID` - Dashboard channel for trading alerts
- `SMARTMONEY_CHANNEL_ID` - Smart Money channel for top tokens

### **Optional APIs:**
- `BAGS_API_KEY` - Bags API key (recommended)
- `BIRDEYE_API_KEY` - Birdeye API key
- `GMGN_ROUTE_KEY` - GMGN router key

**Files:** `pools_js/all-dex.env`, `pools_js/env.example`

---

## 📊 STATISTICS

**Total scoring modules (V1):** 7 modules  
**Total scoring modules (V2):** 8 modules  
**Maximum total score:** 100 points  
**DEXes monitored:** 16 DEXes  
**APIs in use:** 8 APIs  
**APIs unavailable:** 2 main APIs (Telegram, Twitter)  
**Alert formats:** 3 formats (Legacy, V1, V2)  
**Daily investment management:** ✅ Enabled

---

## 🎯 CONCLUSION

The project is a complete gem hunting bot system with:
- ✅ Real-time pool monitoring across 16 DEXes
- ✅ Dual scoring engines (V1 and V2) with 100 points each
- ✅ Enhanced UX alert formats with archetype, sniper window, and expected outcomes
- ✅ Daily investment management with intelligent token selection
- ✅ Auto-trading with multiple fallbacks
- ✅ Position monitoring with advanced sell strategies
- ✅ Smart Money alerts for top-quality tokens
- ⚠️ Some scoring modules incomplete due to missing API keys (Telegram, Twitter)

**Strengths:**
- Modular scoring system, easily extensible
- Multiple trading routes (Bags → Vendor → Jupiter)
- Real-time monitoring with WebSocket
- Comprehensive risk management
- Enhanced UX for faster decision-making
- Daily limits prevent over-trading
- Adjusted scoring accounts for missing data

**Areas for Improvement:**
- Need API keys for Telegram and Twitter for complete scoring
- Could add Birdeye API for more accurate data
- Could optimize RPC calls to reduce costs
- Could add more archetype classifications
- Could enhance expected outcome predictions with ML

---

**Last Updated:** January 2025  
**Version:** 2.0
