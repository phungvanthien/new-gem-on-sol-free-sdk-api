# 📊 Hướng Dẫn Sử Dụng Daily Token Selector

## 🎯 Mục Đích

Daily Token Selector giúp bạn:
- **Chọn top 5 token tốt nhất mỗi ngày** để đầu tư
- **Điều chỉnh điểm số** khi thiếu API (Telegram, Twitter)
- **Tự động reset mỗi ngày** để bắt đầu lại từ đầu
- **Đầu tư 0.05 SOL/token** (tổng 0.25 SOL/ngày)

---

## ⚙️ Cấu Hình

Thêm vào file `.env` hoặc `all-dex.env`:

```bash
## Daily Token Selector Configuration
## Maximum number of tokens to buy per day (top 5 selection)
DAILY_MAX_TRADES=5

## Position size per token in daily selector (in SOL)
DAILY_POSITION_SIZE=0.05
```

---

## 🔄 Cách Hoạt Động

### 1. **Thu thập Candidates (Tự động)**
- Khi bot phát hiện pool mới và tính Gem Score
- Token có `verdict` = WATCH, SPECULATIVE BUY, hoặc STRONG BUY
- Token được tự động thêm vào daily selector

### 2. **Điều chỉnh Điểm Số (Adjusted Score)**
Hệ thống tự động điều chỉnh điểm khi thiếu data:

**Penalty:**
- Data completeness < 70%: -10 điểm
- Confidence = LOW: -3 điểm
- Anti-Rug < 8: **REJECT** (0 điểm)

**Bonus:**
- Confidence = HIGH: +2 điểm

**Không Penalty:**
- Community Quality = 0 (thiếu Telegram API) → **Không bị trừ điểm** (đã tính trong data completeness)

### 3. **Ranking & Selection**
Tokens được rank theo:
1. **Adjusted Score** (descending) - Quan trọng nhất
2. **Data Completeness** (descending) - Ưu tiên data đầy đủ
3. **Confidence Level** (high > medium > low)

### 4. **Tự Động Mua (Mỗi 30 giây)**
- Bot kiểm tra top candidates mỗi 30 giây
- Mua top 5 tokens tốt nhất (theo adjusted score)
- Tự động dừng khi đã mua 5 tokens/ngày

---

## 📊 Tiêu Chí Lựa Chọn

### **Minimum Requirements:**
- ✅ Verdict: WATCH, SPECULATIVE BUY, hoặc STRONG BUY
- ✅ Adjusted Score ≥ 40 điểm
- ✅ Anti-Rug ≥ 8 điểm (bắt buộc)
- ✅ Đáp ứng tất cả entry conditions

### **Ưu Tiên:**
1. **STRONG BUY (≥ 75 điểm)** - Ưu tiên cao nhất
2. **SPECULATIVE BUY (60-74 điểm)** - Ưu tiên trung bình
3. **WATCH (40-59 điểm)** - Ưu tiên thấp

---

## 📈 Ví Dụ Scoring

### **Token A:**
- Total Score: 70/100
- Anti-Rug: 16/20 ✅
- Early Traction: 12/15 ✅
- Liquidity: 10/15 ✅
- Dev Behavior: 10/15 ✅
- Meme Strength: 8/12 ✅
- Tokenomics: 6/8 ✅
- Community Quality: 0/10 (thiếu API) ⚠️
- **Data Completeness:** 6/7 = 85.7%
- **Adjusted Score:** 70 + 2 (high confidence) = **72 điểm**
- **Verdict:** SPECULATIVE BUY
- **Kết quả:** ✅ Được chọn (nếu trong top 5)

### **Token B:**
- Total Score: 65/100
- Anti-Rug: 6/20 ❌
- **Adjusted Score:** 0 (hard reject)
- **Kết quả:** ❌ Bị loại (Anti-Rug < 8)

### **Token C:**
- Total Score: 45/100
- Anti-Rug: 10/20 ✅
- Data Completeness: 50% (thiếu nhiều data)
- **Adjusted Score:** 45 - 2 (low completeness) - 3 (low confidence) = **40 điểm**
- **Verdict:** WATCH
- **Kết quả:** ⚠️ Có thể được chọn nếu không có token tốt hơn

---

## 🔍 Monitoring

### **Console Logs:**
```
📊 Daily Selector Stats: 2/0.25 SOL invested today, 3 remaining, 15 in queue
💰 Attempting to buy TOKEN (Adjusted Score: 72.0/100, Data Completeness: 85.7%)
✅ Successfully bought TOKEN - 3/5 daily trades completed
```

### **Daily Stats:**
- `boughtToday`: Số token đã mua hôm nay
- `remaining`: Số token còn lại có thể mua
- `candidatesInQueue`: Số candidates đang chờ trong queue
- `topCandidates`: Top 10 candidates (để xem)

---

## ⚠️ Lưu Ý

1. **Reset Tự Động:** Hệ thống tự động reset mỗi ngày (00:00 UTC)
2. **Không Mua Trùng:** Mỗi token chỉ được mua 1 lần/ngày
3. **Ưu Tiên Data Đầy Đủ:** Tokens có data đầy đủ sẽ được ưu tiên hơn
4. **Anti-Rug Bắt Buộc:** Token có Anti-Rug < 8 sẽ bị reject dù điểm cao

---

## 🎯 Kết Quả Mong Đợi

Với cấu hình hiện tại:
- **5 tokens/ngày**
- **0.05 SOL/token**
- **Tổng: 0.25 SOL/ngày**
- **Tổng/tháng: ~7.5 SOL** (30 ngày)

Hệ thống sẽ tự động chọn **top 5 tokens tốt nhất** dựa trên adjusted score, đảm bảo bạn đầu tư vào những token có tiềm năng cao nhất mỗi ngày.
