# 🚀 GemScore Engine V2 - Migration Guide

## ✅ Đã Hoàn Thành

### **1. GemScore Engine V2 Core**
- ✅ `gemScoreEngineV2.ts` - Main engine với play style và risk profile
- ✅ Interface mới: `GemScoreV2Result` với `playStyle` và `riskProfile`

### **2. Scoring Modules V2 (8 modules, 100 points)**

| Module | File | Points | Status |
|--------|------|--------|--------|
| Anti-Rug Safety | `scoringV2/antiRugV2.ts` | 25 | ✅ |
| First Buyers Quality | `scoringV2/firstBuyersScore.ts` | 15 | ✅ |
| Early Traction | `scoringV2/earlyTractionV2.ts` | 15 | ✅ |
| Holder Curve Shape | `scoringV2/holderCurveScore.ts` | 10 | ✅ |
| Sniper & Bot Risk | `scoringV2/sniperRiskScore.ts` | 10 | ✅ |
| Dev Reputation | `scoringV2/devReputationScore.ts` | 10 | ✅ |
| Exit Liquidity Safety | `scoringV2/exitSafetyScore.ts` | 8 | ✅ |
| Narrative & Meme | `scoringV2/narrativeScoreV2.ts` | 7 | ✅ |

### **3. Tích Hợp**
- ✅ Thêm `fetchGemScoreV2()` vào `TokenData` class
- ✅ Config `USE_GEMSCORE_V2` để chọn engine
- ✅ Adapter để format V2 cho Telegram
- ✅ Tương thích với daily selector

---

## 🔄 So Sánh V1 vs V2

### **V1 (Hiện tại - 100 points):**
```
• Anti-Rug & Safety: 20
• Meme Strength: 12
• Early Traction: 15
• Liquidity & Volume: 15
• Dev & Deployer: 15
• Community Quality: 10
• Tokenomics: 8
```

### **V2 (Mới - 100 points):**
```
• Anti-Rug Safety: 25 (+5)
• First Buyers Quality: 15 (NEW)
• Early Traction: 15 (enhanced)
• Holder Curve Shape: 10 (NEW)
• Sniper & Bot Risk: 10 (NEW)
• Dev Reputation: 10 (from Dev & Deployer)
• Exit Liquidity Safety: 8 (NEW)
• Narrative & Meme: 7 (from Meme Strength)
```

**Thay đổi chính:**
- ✅ Tách First Buyers Quality (15) - phân tích chất lượng buyers đầu tiên
- ✅ Tách Sniper & Bot Risk (10) - phát hiện bot và sniper
- ✅ Tách Holder Curve (10) - phân tích pattern tăng trưởng
- ✅ Tách Exit Safety (8) - đảm bảo có thể bán được
- ✅ Nâng Anti-Rug từ 20 → 25 points
- ✅ Đơn giản hóa Narrative từ 12 → 7 points (không cần social APIs)

---

## 🎮 Play Styles (V2)

### **SCALP_MEME**
- First buyers ≥ 12/15
- Sniper risk ≥ 8/10
- Early traction ≥ 10/15
- **Use case:** Quick trades, meme pumps

### **MOMENTUM**
- Early traction ≥ 12/15
- Holder curve ≥ 7/10
- **Use case:** Trend following

### **SMART_MONEY**
- Dev reputation ≥ 7/10
- First buyers ≥ 10/15
- **Use case:** Follow smart money

### **AVOID**
- Anti-rug < 10/25
- Hoặc scores thấp
- **Use case:** Skip

---

## ⚙️ Cách Sử Dụng

### **Option 1: Sử dụng V2 (Recommended)**

Thêm vào `all-dex.env`:
```bash
USE_GEMSCORE_V2=1
```

Bot sẽ tự động sử dụng V2 engine với:
- Play style classification
- Risk profile assessment
- Enhanced modules

### **Option 2: Giữ V1 (Default)**

```bash
USE_GEMSCORE_V2=0
# hoặc không set (default = 0)
```

---

## 📊 Output Format V2

### **Telegram Alert:**
```
💎 GEM SCORE V2: 71/100
🎮 Play Style: SCALP_MEME
⚠️ Risk Profile: MEDIUM

📊 Score Breakdown:
• 🛡️ Anti-Rug & Safety: 22/25
• 👥 First Buyers Quality: 13/15
• 📈 Early Traction: 11/15
• 📊 Holder Curve: 6/10
• 🤖 Sniper Risk: 8/10
• 🧠 Dev Reputation: 4/10
• 🚪 Exit Safety: 7/8
• 🎭 Narrative: 5/7

🚩 Flags:
• LP_NOT_BURNED
• SERIAL_LAUNCHER

📝 Summary: Total Score: 71/100 | Play Style: SCALP_MEME | Risk Profile: MEDIUM
```

---

## 🔍 Chi Tiết Modules

### **1. Anti-Rug Safety V2 (25 points)**
- LP Burned/Locked: 10 points
- Mint Authority: 5 points
- Freeze Authority: 5 points
- Dev Allocation: 3 points
- Top 10 Concentration: 2 points

### **2. First Buyers Quality (15 points) - NEW**
- Wallet Age Analysis: 5 points
- Buy Spacing: 5 points
- Bundled Transactions: 3 points
- Reused Funding: 2 points
- Classification: CLEAN / MIXED / SNIPER_HEAVY

### **3. Early Traction V2 (15 points)**
- Volume/MC Ratio: 5 points
- Holder Growth: 4 points
- TX Velocity: 3 points
- Unique Buyers: 2 points
- Wash Trading Detection: -1 penalty

### **4. Holder Curve Shape (10 points) - NEW**
- Organic growth: 10 points
- Spiky growth: 5 points
- Fake/slow growth: 2 points
- Curve Type: ORGANIC / SPIKY / FAKE

### **5. Sniper & Bot Risk (10 points) - NEW**
- Same-slot buys: -3 penalty
- Identical amounts: -2 penalty
- Fast in-out: -2 penalty
- Risk Level: NONE / LOW / HIGH

### **6. Dev Reputation (10 points)**
- Wallet Age: 3 points
- Previous Launches: 4 points
- Success Rate: 3 points
- Profile: TRUSTED / SERIAL / UNKNOWN

### **7. Exit Liquidity Safety (8 points) - NEW**
- Swap Routes: 3 points
- Liquidity Depth: 3 points
- Slippage Simulation: 2 points
- Exit Risk: LOW / MEDIUM / HIGH

### **8. Narrative V2 (7 points)**
- Meme Patterns: 4 points
- Naming Quality: 2 points
- Launch Source: 1 point
- Strength: WEAK / AVERAGE / STRONG

---

## 🚀 Next Steps

1. **Test V2 với real tokens:**
   ```bash
   USE_GEMSCORE_V2=1 npm start
   ```

2. **So sánh kết quả V1 vs V2:**
   - Chạy song song và so sánh scores
   - Đánh giá play style accuracy
   - Kiểm tra risk profile

3. **Tối ưu hóa:**
   - Cải thiện first buyers analysis (cần transaction parsing)
   - Enhance sniper detection (cần slot analysis)
   - Improve exit safety (test actual swap routes)

4. **Deploy:**
   - Sau khi test xong, set `USE_GEMSCORE_V2=1` để dùng V2
   - Monitor và điều chỉnh thresholds

---

## 📝 Notes

- **V2 modules có một số placeholder** cho features cần transaction parsing đầy đủ
- **Có thể chạy song song V1 và V2** để so sánh
- **Daily selector tương thích** với cả V1 và V2
- **Tất cả modules đều có error handling** và fallback values

---

## 🎯 Kết Luận

GemScore Engine V2 đã được tạo với:
- ✅ 8 modules scoring (100 points)
- ✅ Play style classification
- ✅ Risk profile assessment
- ✅ Enhanced first buyers analysis
- ✅ Sniper & bot detection
- ✅ Exit liquidity safety
- ✅ Tích hợp vào hệ thống hiện tại

**Sẵn sàng để test và deploy!** 🚀
