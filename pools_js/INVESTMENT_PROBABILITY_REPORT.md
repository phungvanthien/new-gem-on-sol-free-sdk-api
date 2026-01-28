# 📊 BÁO CÁO XÁC SUẤT ĐẦU TƯ 5 MÃ TOKEN/NGÀY (TRONG 60s)

## 🎯 Mục Tiêu

Đầu tư **5 mã token/ngày**, mỗi mã **0.05 SOL**, trong vòng **60 giây** từ lúc pool được mở.

---

## 📈 KẾT QUẢ PHÂN TÍCH

### **Scenario 1: Tiêu chí hiện tại (thiếu APIs)**

**Giả định:**
- 50 pools mới/ngày
- Window time: 60 giây
- Min score: 40 điểm
- Thiếu Telegram API (Community Quality = 0)
- Thiếu Twitter API (Social Momentum = 0)

**Kết quả:**
- ✅ **Xác suất có ≥5 tokens: 34.0%** ❌
- 📊 **Expected tokens: 3.84 tokens/ngày**
- ⚠️ **Đánh giá: Xác suất THẤP**

**Phân bố verdict:**
- REJECT: 20 pools (40%) - Anti-rug < 8 hoặc total < 40
- IGNORE: 15 pools (30%) - Total 40-59 nhưng không đủ tốt
- WATCH: 7 pools (15%) - Total 40-59, có tiềm năng
- SPECULATIVE BUY: 6 pools (12%) - Total 60-74
- STRONG BUY: 1 pool (3%) - Total ≥ 75

**Tokens đạt điều kiện:**
- Tổng WATCH+: 14 tokens
- Có thể vào top 5: 5 tokens
- Pass entry conditions + top 5: **3.84 tokens**

---

## 🔍 PHÂN TÍCH CHI TIẾT

### **Vấn đề chính:**

1. **Thiếu APIs → Data Completeness thấp**
   - Community Quality: 0/10 (thiếu Telegram API)
   - Social Momentum: 0/18 (thiếu Twitter API)
   - → Adjusted score bị giảm
   - → Ít tokens đạt threshold

2. **Window time ngắn (60s)**
   - Cần thời gian để:
     - Fetch data (RPC calls)
     - Tính Gem Score (7 modules)
     - Check entry conditions
   - → Nhiều tokens bị miss do timeout

3. **Entry conditions strict**
   - Min quote: 30 SOL (có thể config = 5 SOL)
   - Max pool age: 60s
   - Top 1 < 30%, Top 3 < 60%
   - → Nhiều tokens không pass

---

## 💡 CÁC SCENARIO CẢI THIỆN

### **Scenario 2: Nới lỏng min score (40 → 35)**

**Thay đổi:**
- Min score: 35 điểm (thay vì 40)
- Verdict IGNORE giảm từ 30% → 25%
- Verdict WATCH tăng từ 15% → 25%

**Kết quả:**
- ✅ Xác suất: **39.8%** (+5.8%)
- 📊 Expected tokens: **4.14 tokens**
- ⚠️ Vẫn THẤP nhưng cải thiện

---

### **Scenario 3: Tăng số pools (50 → 100/ngày)**

**Thay đổi:**
- Monitor nhiều DEX hơn
- Hoặc thời gian hoạt động dài hơn

**Kết quả:**
- ✅ Xác suất: **93.2%** (+59.2%) 🎯
- 📊 Expected tokens: **8.64 tokens**
- ✅ **Xác suất CAO - Có thể đạt được!**

---

### **Scenario 4: Tăng window time (60s → 120s)**

**Thay đổi:**
- `BUY_FILTER_MAX_POOL_AGE_SEC`: 60 → 120
- Entry pass rate tăng ~20%

**Kết quả:**
- ✅ Xác suất: **44.7%** (+10.7%)
- 📊 Expected tokens: **4.39 tokens**
- ⚠️ Cải thiện nhưng vẫn THẤP

---

## 🎯 KHUYẾN NGHỊ

### **Option 1: Kết hợp nhiều cải thiện** ⭐ (Khuyến nghị)

**Thay đổi:**
1. Nới lỏng min score: 40 → 35
2. Tăng window time: 60s → 120s
3. Giảm min quote: 30 SOL → 5 SOL (đã config)

**Kết quả dự kiến:**
- Xác suất: **~50-60%**
- Expected tokens: **~4.5-5 tokens/ngày**

**Cách thực hiện:**
```bash
# Trong all-dex.env
BUY_FILTER_MAX_POOL_AGE_SEC=120
# Trong gemScoreEngine.ts: thay đổi threshold IGNORE từ 40 → 35
```

---

### **Option 2: Chấp nhận 3-4 tokens/ngày** ✅ (Thực tế)

**Thay đổi:**
- Giữ nguyên tiêu chí
- Điều chỉnh `DAILY_MAX_TRADES=4` hoặc `3`

**Kết quả:**
- Xác suất có ≥3 tokens: **~70-80%**
- Xác suất có ≥4 tokens: **~50-60%**
- Expected: **3.84 tokens/ngày**

**Cách thực hiện:**
```bash
# Trong all-dex.env
DAILY_MAX_TRADES=4
DAILY_POSITION_SIZE=0.0625  # 0.25 SOL / 4 tokens
```

---

### **Option 3: Đầu tư vào APIs** 💰 (Lâu dài)

**Thay đổi:**
- Mua Telegram Bot API (free, nhưng cần bot được add vào groups)
- Mua Twitter/X API ($100-5000/tháng)

**Kết quả:**
- Data Completeness tăng từ ~70% → ~90%
- Adjusted score tăng ~5-10 điểm
- Xác suất: **~50-60%**

**Chi phí:**
- Telegram: Free (nhưng cần setup)
- Twitter: $100-5000/tháng

---

### **Option 4: Tăng số pools** 📈 (Hiệu quả nhất)

**Thay đổi:**
- Monitor thêm DEXes
- Hoặc chạy bot 24/7 với nhiều instances

**Kết quả:**
- Xác suất: **93.2%** (với 100 pools/ngày)
- Expected: **8.64 tokens/ngày**

**Cách thực hiện:**
- Đã enable tất cả DEXes trong `ENABLE_DEXES`
- Có thể chạy thêm bot instances

---

## 📊 SO SÁNH CÁC OPTIONS

| Option | Xác suất | Expected Tokens | Chi phí | Độ khó |
|--------|----------|-----------------|---------|--------|
| **Hiện tại** | 34.0% | 3.84 | $0 | - |
| **Option 1** (Kết hợp) | ~55% | ~4.8 | $0 | Dễ |
| **Option 2** (3-4 tokens) | ~70% | 3.84 | $0 | Dễ |
| **Option 3** (APIs) | ~55% | ~4.5 | $100-5000/tháng | Trung bình |
| **Option 4** (100 pools) | 93.2% | 8.64 | $0 | Dễ |

---

## 🎯 KẾT LUẬN

### **Với tiêu chí hiện tại:**
- ❌ **Xác suất: 34%** - Khó đạt 5 tokens/ngày
- ✅ **Expected: 3.84 tokens/ngày** - Có thể đạt 3-4 tokens

### **Khuyến nghị ngắn hạn:**
1. **Option 2**: Chấp nhận 3-4 tokens/ngày (thực tế nhất)
2. **Option 1**: Kết hợp nới lỏng + tăng window time

### **Khuyến nghị dài hạn:**
1. **Option 4**: Tăng số pools (hiệu quả nhất)
2. **Option 3**: Đầu tư APIs (nếu có budget)

---

## 📝 CẤU HÌNH ĐỀ XUẤT

### **Cấu hình tối ưu (Option 1 + 2):**

```bash
# all-dex.env
DAILY_MAX_TRADES=4  # Chấp nhận 3-4 tokens/ngày
DAILY_POSITION_SIZE=0.0625  # 0.25 SOL / 4 = 0.0625 SOL/token

# Nới lỏng entry conditions
BUY_FILTER_MAX_POOL_AGE_SEC=120  # Tăng từ 60s
BUY_FILTER_MIN_QUOTE_SOL=5  # Đã config

# Trong gemScoreEngine.ts: thay đổi
# IGNORE threshold: 40 → 35
```

**Kết quả dự kiến:**
- Xác suất có ≥4 tokens: **~60-70%**
- Expected: **~4 tokens/ngày**
- Tổng đầu tư: **0.25 SOL/ngày** (như kế hoạch)

---

## 🔄 MONITORING & ĐIỀU CHỈNH

Sau khi chạy 1 tuần, kiểm tra:
1. Số tokens thực tế mua được/ngày
2. Tỷ lệ pass entry conditions
3. Phân bố verdict thực tế
4. Điều chỉnh thresholds dựa trên dữ liệu thực tế

**Script phân tích:**
```bash
npx tsx analyze_investment_probability.ts
```
