# 📊 BÁO CÁO ĐẦY ĐỦ VỀ DỰ ÁN GEM HUNTING BOT

## 🎯 TỔNG QUAN DỰ ÁN

**Tên dự án:** Solana Gem Hunting & Auto-Trading Bot  
**Mục đích:** Tự động phát hiện, phân tích và giao dịch các token mới được tạo trên Solana DEXes  
**Ngôn ngữ:** TypeScript (Node.js)  
**Blockchain:** Solana Mainnet

---

## 🚀 TÍNH NĂNG CHÍNH

### 1. **Real-time Pool Monitoring (Giám sát Pool theo thời gian thực)**

**Mô tả:** Bot theo dõi các DEX trên Solana để phát hiện pool mới được tạo

**DEXes được hỗ trợ:**
- **Raydium:** AMM, CLMM, CPMM, Launchpad
- **Meteora:** AMM, DLMM, DAMM V2, DBC (Dynamic Bonding Curve)
- **Orca:** Whirlpool
- **Pump.fun:** Launchpad meme token
- **PumpSwap:** AMM
- **Moonit:** Launchpad
- **Heaven:** Launchpad
- **Sugar:** Launchpad
- **Boop.fun:** Launchpad

**Cơ chế phát hiện:**
- **WebSocket Subscriptions:** Subscribe vào program logs của từng DEX để nhận thông báo real-time
- **HTTP Polling:** Fallback khi WebSocket bị rate limit (429)
- **Transaction Parsing:** Phân tích transaction logs để tìm các event `initialize`, `create`, `Initialize`

**File liên quan:**
- `pools_js/index.ts` (lines 400-647)
- `pools_js/services/solanaSubscriptionService.ts`

---

### 2. **Gem Score Engine (Hệ thống chấm điểm tự động)**

**Mô tả:** Hệ thống scoring đa module để đánh giá token từ 0-100 điểm

**Các module scoring (Tổng = 100 điểm):**

#### 🛡️ **Anti-Rug & Safety (20 điểm)**
- LP Burned: 8 điểm
- Mint Authority Revoked: 4 điểm
- Freeze Authority Revoked: 4 điểm
- Holder Distribution: 4 điểm
- Dev Allocation & Top 10: Chỉ red flags (điểm tính trong Tokenomics)

**File:** `pools_js/antiRugScoring.ts`

#### 🎭 **Meme Strength & Narrative (12 điểm)**
- Launch Source (meme-native platforms): 3 điểm
- Narrative Fit (AI, PolitiFi, Animal, Slang): 5 điểm
- Early Viral Signals: 4 điểm

**File:** `pools_js/memeStrengthScoring.ts`

#### 📈 **Early Traction (15 điểm)**
- Holder Growth Rate: 3 điểm
- Transaction Velocity: 3 điểm
- Unique Buyer Count: 2 điểm
- Volume Acceleration: 2 điểm
- Wallet Age Distribution: 2 điểm
- Early Adopter Activity: 3 điểm

**File:** `pools_js/earlyTractionScoring.ts`

#### 💰 **Liquidity & Volume (15 điểm)**
- Initial Liquidity Size: 6 điểm
- Volume Growth: 5 điểm
- Buy/Sell Ratio: 3 điểm
- Slippage Stability: 1 điểm

**File:** `pools_js/liquidityVolumeScoring.ts`

#### 🧠 **Dev & Deployer Behavior (15 điểm)**
- Deployer History (wallet age, previous deploys): 5 điểm
- Early Dumps Detection: 4 điểm
- Smart Money Signals: 4 điểm
- Re-buy Behavior: 2 điểm

**File:** `pools_js/deployerSmartMoneyScoring.ts`, `pools_js/devBehaviorScoring.ts`

#### 👥 **Community Quality (10 điểm)**
- Voice Chat Activity: 2 điểm
- Raiding Coordination: 2 điểm
- Meme Culture Strength: 2 điểm
- Organic Holder Advocacy: 1 điểm
- Price-Only Chat Penalty: 1 điểm
- Telegram Growth: 2 điểm (gộp từ Social Momentum)

**File:** `pools_js/communityQualityScoring.ts`

#### ⚖️ **Tokenomics & Distribution (8 điểm)**
- Supply Distribution (Dev + Top 10): 4 điểm
- Lock & Vesting: 2 điểm
- Airdrop Fairness: 2 điểm

**File:** `pools_js/tokenomicsScoring.ts`

**Verdict Logic:**
- **REJECT:** Anti-Rug < 8 điểm
- **IGNORE:** Total < 40 điểm
- **WATCH:** 40-60 điểm
- **SPECULATIVE BUY:** 60-75 điểm
- **STRONG BUY:** ≥ 75 điểm

**File:** `pools_js/gemScoreEngine.ts`

---

### 3. **Auto-Trading System (Hệ thống giao dịch tự động)**

#### 3.1. **Auto-Buy (Mua tự động)**

**Điều kiện mua:**
- Gem Score ≥ 40 điểm (WATCH trở lên)
- Anti-Rug Score ≥ 8 điểm
- Pool age < 5 phút
- Liquidity ≥ 5 SOL
- Top 1 holder < 50%
- Top 3 holders < 80%
- Có thể bán được (pre-check sell route)

**Quy trình mua (Priority Order):**
1. **Bags API** (Priority #1) - Sử dụng Bags SDK
2. **Vendor-solana-trade** (Priority #2) - Direct swap qua pool gốc
3. **Jupiter API** (Priority #3) - Fallback routing
4. **GMGN Router** (Optional) - Nếu có API key

**File:** `pools_js/index.ts` (lines 2562-3176)

#### 3.2. **Auto-Sell (Bán tự động)**

**Chiến lược bán:**
- **Ladder Sells:** Bán theo multiples (2x: 50%, 3x: 25%, 4x: 25%, 5x: 100%)
- **Trailing Stop:** Bán hết nếu giảm >25% từ đỉnh
- **Volume Spike Detection:** Bán hết nếu volume tăng ≥3x baseline
- **Holders Drop Detection:** Bán hết nếu số holders giảm ≥20%

**Quy trình bán (Priority Order):**
1. **Bags API** (Priority #1)
2. **Direct Swap** (Priority #2) - Qua pool gốc nếu có
3. **Jupiter API** (Priority #3) - Fallback

**File:** `pools_js/index.ts` (lines 3360-3920)

#### 3.3. **Position Monitoring (Giám sát vị thế)**

**Tính năng:**
- Real-time balance tracking (WebSocket subscriptions)
- Price monitoring (Jupiter quote API)
- PnL calculation
- Portfolio reports

**File:** `pools_js/index.ts` (lines 4021-4168, 4735-4846)

---

### 4. **Telegram Integration (Tích hợp Telegram)**

**Chức năng:**
- Gửi alerts về pool mới vào channel chính (`CHANNEL_ID`)
- Gửi trading notifications vào dashboard channel (`DASHBOARD_CHANNEL_ID`)
- Portfolio reports
- Bot commands (nếu có)

**File:** `pools_js/index.ts` (lines 2067-2250)

---

## 🔄 LUỒNG THỰC HIỆN (WORKFLOW)

### **Phase 1: Pool Detection (Phát hiện Pool)**

```
1. Bot khởi động → Subscribe WebSocket vào các DEX programs
   └─> Hoặc sử dụng HTTP Polling (nếu USE_POLLING=1)

2. Khi có transaction mới:
   └─> Parse logs để tìm "initialize", "create", "Initialize"
   └─> Extract tokenA, tokenB, amounts từ postTokenBalances
   └─> Extract pool address từ transaction accounts

3. Tạo TokenData object:
   └─> TokenA (base token - token mới)
   └─> TokenB (quote token - thường là SOL)
   └─> Source (DEX name)
   └─> BlockTime (timestamp)
   └─> PoolAddress
```

**File:** `pools_js/index.ts` (lines 559-647)

---

### **Phase 2: Data Collection (Thu thập dữ liệu)**

```
1. fetchBaseInfo() được gọi:
   ├─> fetchTokenSupply() - Lấy total supply
   ├─> fetchTopHolders() - Lấy top 6 holders + balances
   ├─> fetchTokenCreators() - Lấy creator info từ Bags API
   ├─> fetchTokenLaunchInfo() - Lấy metadata (name, symbol, image, social)
   └─> fetchSocialStats() - Lấy follower counts (GitHub/X)

2. Scoring modules (chạy song song với timeout):
   ├─> fetchAntiRugScore() - Anti-rug analysis
   ├─> fetchMemeStrengthScore() - Meme strength
   ├─> fetchEarlyTractionScore() - Early traction
   ├─> fetchCommunityQualityScore() - Community quality
   ├─> fetchDeployerSmartMoneyScore() - Deployer analysis
   └─> fetchGemScore() - Final aggregated score
```

**File:** `pools_js/index.ts` (lines 1661-1966)

---

### **Phase 3: Alert Generation (Tạo thông báo)**

```
1. Build Telegram message:
   ├─> Token info (name, symbol, price, market cap)
   ├─> Token launch info (metadata, social links)
   ├─> Token creators (with links)
   ├─> Top holders (with balances)
   ├─> Gem Score breakdown (với icons)
   └─> Risks section (mint/freeze authority, mutable metadata)

2. Send to channel:
   └─> CHANNEL_ID (main alerts)
   └─> DASHBOARD_CHANNEL_ID (trading notifications)
```

**File:** `pools_js/index.ts` (lines 2067-2250)

---

### **Phase 4: Auto-Trading (Nếu enabled)**

```
1. checkAndExecuteTrade() được gọi:
   ├─> checkEntryConditions() - Kiểm tra filters
   │   ├─> Gem Score ≥ 40
   │   ├─> Anti-Rug ≥ 8
   │   ├─> Pool age < 5 phút
   │   ├─> Liquidity ≥ 5 SOL
   │   └─> Pre-check sell route
   │
   └─> executeBuy() - Thực hiện mua
       ├─> Try Bags API (Priority #1)
       ├─> Try Vendor-solana-trade (Priority #2)
       ├─> Try Jupiter API (Priority #3)
       └─> Try GMGN (Optional)

2. Store position:
   └─> activePositions.set() - Lưu entry price, pool address
   └─> Subscribe real-time balance tracking

3. Monitor positions (chạy định kỳ):
   ├─> Check price multiples (2x, 3x, 4x, 5x)
   ├─> Check trailing stop
   ├─> Check volume spike
   ├─> Check holders drop
   └─> Execute sells khi đạt điều kiện
```

**File:** `pools_js/index.ts` (lines 3178-4168)

---

## 🔌 APIs & SDKs SỬ DỤNG

### **1. Solana RPC (Blockchain Data)**

**Provider:** Helius (hiện tại)
- **Endpoint:** `https://mainnet.helius-rpc.com/?api-key=...`
- **WebSocket:** `wss://mainnet.helius-rpc.com/?api-key=...`
- **Rate Limit:** 10 RPS (Requests Per Second)

**Mục đích:**
- Lấy transaction data
- Lấy account info (token supply, balances)
- Lấy token holders (getTokenLargestAccounts)
- Subscribe WebSocket cho real-time updates
- Get token metadata (getProgramAccounts)

**SDK:** `@solana/web3.js`

**File:** `pools_js/index.ts` (lines 70-84)

---

### **2. Bags SDK (@bagsfm/bags-sdk)**

**Mục đích:**
- **Token Creators:** Lấy thông tin creator wallets, social links
- **Trade Quotes:** Lấy swap quotes
- **Create Swap Transactions:** Tạo transaction để swap

**API Endpoints sử dụng:**
- `sdk.state.getTokenCreators(tokenMint)` - Lấy creators
- `sdk.trade.getQuote()` - Lấy quote
- `sdk.trade.createSwapTransaction()` - Tạo swap tx

**API Key:** `BAGS_API_KEY` (required)

**File:** 
- `pools_js/integrations/bags.ts`
- `pools_js/index.ts` (lines 904-1063, 2585-2640)

**Status:** ✅ Đang sử dụng (có API key)

---

### **3. Jupiter API (DEX Aggregator)**

**Endpoints:**
- **Quote API:** `https://quote-api.jup.ag/v6/quote`
- **Lite Quote API:** `https://lite-api.jup.ag/swap/v1/quote`
- **Swap API:** `https://quote-api.jup.ag/v6/swap`
- **Price API:** `https://price.jup.ag/v4/price`

**Mục đích:**
- **Trading:** Fallback khi Bags/vendor-solana-trade không khả dụng
- **Price Lookup:** Lấy giá token hiện tại
- **Route Discovery:** Tìm route tốt nhất để swap

**File:** `pools_js/index.ts` (lines 2756-3110, 3191-3238)

**Status:** ✅ Đang sử dụng (public API, không cần key)

---

### **4. GMGN Router API (Optional)**

**Endpoints:**
- `https://gmgn.ai/defi/router/v1/sol/tx/get_swap_route`
- `https://gmgn.ai/txproxy/v1/send_transaction`
- `https://gmgn.ai/defi/router/v1/sol/tx/get_transaction_status`

**Mục đích:**
- **Anti-MEV Trading:** Bảo vệ khỏi MEV bots
- **Swap Routing:** Alternative swap route

**API Key:** `GMGN_ROUTE_KEY` (optional)

**File:** `pools_js/integrations/gmgn.ts`

**Status:** ⚠️ Có code nhưng chưa enable (GMGN_ENABLED=0)

---

### **5. CoinGecko API**

**Endpoint:** `https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd`

**Mục đích:**
- Lấy giá SOL/USD để tính market cap và giá trị USD

**SDK:** `coingecko-api-v3`

**File:** `pools_js/index.ts` (lines 108-132)

**Status:** ✅ Đang sử dụng (free tier, có rate limit)

---

### **6. DexScreener API**

**Endpoint:** `https://api.dexscreener.com/latest/dex/tokens/{mint}`

**Mục đích:**
- Lấy volume 24h, 6h, 1h
- Lấy thông tin pairs
- Kiểm tra liquidity

**File:** `pools_js/index.ts` (lines 3924-3950)

**Status:** ✅ Đang sử dụng (public API, không cần key)

---

### **7. Birdeye API (Optional)**

**Endpoints:**
- `https://public-api.birdeye.so/defi/price?address={mint}`
- `https://public-api.birdeye.so/v1/token/overview?address={mint}`

**Mục đích:**
- Lấy giá token (fallback khi Jupiter không có)
- Lấy ATH price

**API Key:** `BIRDEYE_API_KEY` (optional)

**File:** `pools_js/index.ts` (lines 3254-3266)

**Status:** ⚠️ Có code nhưng chưa có API key

---

### **8. Telegram Bot API**

**SDK:** `telegraf`

**Mục đích:**
- Gửi alerts về pool mới
- Gửi trading notifications
- Portfolio reports

**File:** `pools_js/index.ts` (lines 90, 2187-2196)

**Status:** ✅ Đang sử dụng (có BOT_TOKEN)

---

### **9. Vendor-solana-trade SDK**

**Package:** Local vendor library (không phải npm package)

**Mục đích:**
- Direct swap qua pool gốc (không qua aggregator)
- Hỗ trợ 15+ DEXes
- MEV protection (Jito, Nozomi, Astralane)

**DEXes hỗ trợ:**
- Pump.fun, PumpSwap
- Raydium (AMM/CLMM/CPMM/Launchpad)
- Meteora (DLMM/DAMM/DBC)
- Orca Whirlpool
- Moonit, Heaven, Sugar, Boop.fun

**File:** `pools_js/dex_swap/vendor_solana_trade.ts`

**Status:** ✅ Đang sử dụng

---

### **10. DEX Native SDKs**

**Các SDK được sử dụng:**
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

**Mục đích:**
- Direct swap qua pool gốc (tốt hơn aggregator về speed và cost)

**File:** `pools_js/dex_swap/dispatcher.ts`, `pools_js/dex_swap/meteora.ts`, `pools_js/dex_swap/orca.ts`

**Status:** ✅ Đang sử dụng

---

## ❌ APIs CHƯA GỌI ĐƯỢC (CHƯA CÓ CHI PHÍ/API KEY)

### **1. Telegram API (cho Community Quality Scoring)**

**Mục đích:**
- Lấy member count, message count
- Phân tích message content (raiding, meme culture, price talk)
- Lấy voice chat events
- Tính unique sender ratio

**Module bị ảnh hưởng:**
- `Community Quality Scoring` (10 điểm)
  - Voice Chat Activity: 0 điểm (không có data)
  - Raiding Coordination: 0 điểm (không có data)
  - Meme Culture Strength: 0 điểm (không có data)
  - Organic Holder Advocacy: 0 điểm (không có data)
  - Price-Only Chat Penalty: 0 điểm (không có data)
  - Telegram Growth: 0 điểm (không có data)

- `Social Momentum Velocity` (đã gộp vào Community Quality)
  - Telegram Member Growth: 0 điểm
  - Message Velocity: 0 điểm
  - Unique Sender Ratio: 0 điểm
  - Chat-TX Correlation: 0 điểm

**Giải pháp hiện tại:**
- Return 0 điểm với message "requires Telegram API access"
- Placeholder logic để không crash

**File:** 
- `pools_js/communityQualityScoring.ts` (lines 141-365)
- `pools_js/socialMomentumVelocity.ts` (lines 164-210)

**Chi phí ước tính:**
- Telegram Bot API: Free (nhưng cần bot được add vào group)
- Telegram Client API (MTProto): Cần account, có thể bị rate limit

---

### **2. Twitter/X API (cho Social Momentum)**

**Mục đích:**
- Lấy follower counts của creators
- Phân tích mentions, hashtags
- Detect raiding coordination
- Social engagement metrics

**Module bị ảnh hưởng:**
- `Social Momentum Velocity` - Twitter/X data không có
- `Community Quality` - Raiding coordination từ Twitter không có

**Giải pháp hiện tại:**
- Web scraping X.com (không ổn định, có thể bị block)
- Return 0 điểm

**File:** `pools_js/index.ts` (lines 852-902)

**Chi phí ước tính:**
- Twitter API v2: $100-5000/tháng (tùy tier)
- X API Basic: $100/tháng
- X API Pro: $5000/tháng

---

### **3. Birdeye API (Optional - đã có code)**

**Mục đích:**
- Lấy giá token chính xác hơn
- Lấy ATH price
- Token analytics

**Giải pháp hiện tại:**
- Fallback sang Jupiter price API
- Không bắt buộc

**File:** `pools_js/index.ts` (lines 3254-3266)

**Chi phí ước tính:**
- Birdeye API: $99-999/tháng (tùy tier)

---

### **4. GMGN Router API (Optional - đã có code)**

**Mục đích:**
- Anti-MEV trading
- Alternative swap route

**Giải pháp hiện tại:**
- Disabled (GMGN_ENABLED=0)
- Fallback sang Jupiter

**File:** `pools_js/integrations/gmgn.ts`

**Chi phí ước tính:**
- GMGN Router: Cần xRouteKey (có thể free hoặc paid)

---

### **5. LunarCrush / Social Analytics APIs**

**Mục đích:**
- Social sentiment analysis
- Engagement metrics
- Influencer tracking

**Status:** ❌ Chưa implement

**Chi phí ước tính:**
- LunarCrush: $99-999/tháng

---

## 📁 CẤU TRÚC FILE

```
pools_js/
├── index.ts                    # Main bot logic, pool monitoring, trading
├── gemScoreEngine.ts          # Aggregates all scoring modules
├── antiRugScoring.ts          # Anti-rug module (20 points)
├── memeStrengthScoring.ts     # Meme strength module (12 points)
├── earlyTractionScoring.ts    # Early traction module (15 points)
├── liquidityVolumeScoring.ts  # Liquidity module (15 points)
├── devBehaviorScoring.ts      # Dev behavior module
├── deployerSmartMoneyScoring.ts # Deployer analysis module
├── communityQualityScoring.ts # Community quality module (10 points)
├── tokenomicsScoring.ts       # Tokenomics module (8 points)
├── socialMomentumVelocity.ts   # Social momentum (gộp vào Community Quality)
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

## 🔧 CẤU HÌNH (ENVIRONMENT VARIABLES)

### **Required:**
- `BOT_TOKEN` - Telegram bot token
- `CHANNEL_ID` - Main channel ID
- `RPC_CONNECTION` - Solana RPC endpoint
- `WSS_CONNECTION` - WebSocket endpoint

### **Optional:**
- `BAGS_API_KEY` - Bags API key (recommended)
- `BIRDEYE_API_KEY` - Birdeye API key
- `GMGN_ROUTE_KEY` - GMGN router key
- `TRADING_ENABLED` - Enable auto-trading (0/1)
- `TRADING_PRIVATE_KEY` - Trading wallet private key
- `DASHBOARD_CHANNEL_ID` - Dashboard channel for trading alerts

**File:** `pools_js/all-dex.env`, `pools_js/env.example`

---

## 📊 THỐNG KÊ

**Tổng số modules scoring:** 7 modules  
**Tổng điểm tối đa:** 100 điểm  
**DEXes được monitor:** 16 DEXes  
**APIs đang sử dụng:** 8 APIs  
**APIs chưa có:** 2 APIs chính (Telegram, Twitter)

---

## 🎯 KẾT LUẬN

Dự án là một hệ thống gem hunting bot hoàn chỉnh với:
- ✅ Real-time pool monitoring
- ✅ Comprehensive scoring system (100 điểm)
- ✅ Auto-trading với multiple fallbacks
- ✅ Position monitoring với advanced sell strategies
- ⚠️ Một số scoring modules chưa đầy đủ do thiếu API keys (Telegram, Twitter)

**Điểm mạnh:**
- Modular scoring system, dễ mở rộng
- Multiple trading routes (Bags → Vendor → Jupiter)
- Real-time monitoring với WebSocket
- Comprehensive risk management

**Điểm cần cải thiện:**
- Cần API keys cho Telegram và Twitter để scoring đầy đủ
- Có thể thêm Birdeye API để có data chính xác hơn
- Có thể optimize RPC calls để giảm chi phí
