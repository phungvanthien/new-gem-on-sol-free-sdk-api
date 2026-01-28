# 🚀 GemScore Engine V2

## 📊 Tổng Quan

GemScore Engine V2 là phiên bản nâng cấp của hệ thống scoring, được thiết kế để:
- **Phát hiện sớm** tokens trong vài phút đầu sau launch
- **Ưu tiên an toàn** (anti-rug) và exit liquidity
- **Phân loại play style** (SCALP_MEME, MOMENTUM, SMART_MONEY, AVOID)
- **Đánh giá risk profile** (LOW, MEDIUM, HIGH)

---

## 🎯 Kiến Trúc

### **Tổng điểm: 100 points**

| Module | Điểm | Mô tả |
|--------|------|-------|
| **Anti-Rug Safety** | 25 | LP burned, authorities revoked, dev allocation |
| **First Buyers Quality** | 15 | Wallet age, buy spacing, bot detection |
| **Early Traction** | 15 | Volume/MC ratio, holder growth, TX velocity |
| **Holder Curve Shape** | 10 | Organic vs spiky vs fake growth |
| **Sniper & Bot Risk** | 10 | Same-slot buys, identical amounts, fast in-out |
| **Dev Reputation** | 10 | Wallet age, previous launches, success rate |
| **Exit Liquidity Safety** | 8 | Swap routes, liquidity depth, slippage |
| **Narrative & Meme** | 7 | Meme patterns, naming quality, launch source |

---

## 📁 Cấu Trúc File

```
pools_js/
├── gemScoreEngineV2.ts          # Main engine
└── scoringV2/
    ├── antiRugV2.ts             # Anti-Rug Safety (25 points)
    ├── firstBuyersScore.ts      # First Buyers Quality (15 points)
    ├── earlyTractionV2.ts       # Early Traction (15 points)
    ├── holderCurveScore.ts       # Holder Curve (10 points)
    ├── sniperRiskScore.ts       # Sniper Risk (10 points)
    ├── devReputationScore.ts    # Dev Reputation (10 points)
    ├── exitSafetyScore.ts       # Exit Safety (8 points)
    └── narrativeScoreV2.ts      # Narrative (7 points)
```

---

## 🔄 So Sánh V1 vs V2

### **V1 (Hiện tại):**
- 7 modules, 100 points
- Verdict: REJECT/IGNORE/WATCH/SPECULATIVE BUY/STRONG BUY
- Confidence level: low/medium/high

### **V2 (Mới):**
- 8 modules, 100 points
- Play Style: SCALP_MEME/MOMENTUM/SMART_MONEY/AVOID
- Risk Profile: LOW/MEDIUM/HIGH
- Enhanced first buyers analysis
- Sniper & bot detection
- Exit liquidity safety
- Holder curve analysis

---

## 🎮 Play Styles

### **SCALP_MEME**
- High first buyers quality (≥12/15)
- Low sniper risk (≥8/10)
- Good early traction (≥10/15)
- **Use case:** Quick in-out trades, meme pumps

### **MOMENTUM**
- Strong traction (≥12/15)
- Good holder growth (≥7/10)
- **Use case:** Trend following, momentum plays

### **SMART_MONEY**
- Good dev reputation (≥7/10)
- Quality first buyers (≥10/15)
- **Use case:** Following smart money, experienced deployers

### **AVOID**
- Anti-rug fails (<10/25)
- Or low scores across modules
- **Use case:** Skip entirely

---

## ⚠️ Risk Profiles

### **LOW**
- Anti-rug ≥ 20/25
- Sniper risk ≥ 8/10
- Dev reputation ≥ 7/10
- Exit safety ≥ 6/8

### **MEDIUM**
- Mixed signals
- Some concerns but not critical

### **HIGH**
- Anti-rug < 15/25
- Sniper risk < 5/10
- Dev reputation < 4/10
- Exit safety < 4/8

---

## 📊 Output Format

```typescript
{
  totalScore: 71, // 0-100
  playStyle: "SCALP_MEME",
  riskProfile: "MEDIUM",
  breakdown: {
    antiRug: { score: 22, maxScore: 25, notes: [...] },
    firstBuyers: { score: 13, maxScore: 15, notes: [...] },
    earlyTraction: { score: 11, maxScore: 15, notes: [...] },
    holderCurve: { score: 6, maxScore: 10, notes: [...] },
    sniperRisk: { score: 8, maxScore: 10, notes: [...] },
    devReputation: { score: 4, maxScore: 10, notes: [...] },
    exitSafety: { score: 7, maxScore: 8, notes: [...] },
    narrative: { score: 5, maxScore: 7, notes: [...] }
  },
  flags: ["LP_NOT_BURNED", "SERIAL_LAUNCHER"],
  summary: "Total Score: 71/100 | Play Style: SCALP_MEME | Risk Profile: MEDIUM"
}
```

---

## 🔌 Tích Hợp

### **Cách sử dụng:**

```typescript
import { evaluateTokenV2 } from "./gemScoreEngineV2.js";

const result = await evaluateTokenV2(
  connection,
  tokenMint,
  poolAddress,
  tokenSymbol,
  tokenName,
  poolCreationTime,
  source,
  quoteValue,
  creatorWallets,
  deployerWallet,
  rpcLimiter
);

console.log(`Score: ${result.totalScore}/100`);
console.log(`Play Style: ${result.playStyle}`);
console.log(`Risk: ${result.riskProfile}`);
```

---

## 🆕 Tính Năng Mới

### **1. First Buyers Quality (15 points)**
- Phân tích wallet age của 10-20 buyers đầu tiên
- Phát hiện bot-like behavior (same-slot buys)
- Phát hiện bundled transactions
- Classification: CLEAN / MIXED / SNIPER_HEAVY

### **2. Sniper & Bot Risk (10 points)**
- Detect multiple buys trong cùng slot
- Detect identical buy amounts
- Detect fast in-fast out behavior
- Risk level: NONE / LOW / HIGH

### **3. Holder Curve Shape (10 points)**
- Phân tích pattern tăng trưởng holders
- Phát hiện organic vs spiky vs fake growth
- Curve type: ORGANIC / SPIKY / FAKE

### **4. Exit Liquidity Safety (8 points)**
- Kiểm tra swap routes (Raydium/Jupiter/Meteora)
- Đánh giá liquidity depth
- Simulate slippage (1-2%)
- Exit risk: LOW / MEDIUM / HIGH

### **5. Dev Reputation (10 points)**
- Wallet age của deployer
- Số lượng previous launches
- Success rate (nếu có data)
- Profile: TRUSTED / SERIAL / UNKNOWN

---

## 🔄 Migration từ V1

### **Tương đương modules:**

| V1 Module | V2 Module | Thay đổi |
|-----------|-----------|----------|
| Anti-Rug (20) | Anti-Rug V2 (25) | +5 points, enhanced checks |
| Early Traction (15) | Early Traction V2 (15) | Enhanced với volume/MC ratio |
| Meme Strength (12) | Narrative V2 (7) | Simplified, no social APIs |
| Dev Behavior (15) | Dev Reputation (10) | Focused on reputation |
| - | First Buyers (15) | **NEW** |
| - | Holder Curve (10) | **NEW** |
| - | Sniper Risk (10) | **NEW** |
| - | Exit Safety (8) | **NEW** |

---

## 📝 Notes

- **Không cần X/Twitter API** - Tất cả analysis dựa trên on-chain data
- **Modular design** - Dễ mở rộng và test
- **Human-readable notes** - Mỗi module có giải thích chi tiết
- **Production-ready** - Sẵn sàng tích hợp vào bot

---

## 🚀 Next Steps

1. ✅ Tạo tất cả modules
2. ⏳ Tích hợp vào `index.ts`
3. ⏳ Test với real tokens
4. ⏳ So sánh kết quả V1 vs V2
5. ⏳ Deploy và monitor
