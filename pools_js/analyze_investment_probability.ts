/**
 * Phân tích xác suất đầu tư 5 mã token trong 60s
 * Dựa trên tiêu chí chấm điểm hiện tại (thiếu APIs)
 */

interface TokenAnalysis {
  tokenMint: string;
  verdict: "REJECT" | "IGNORE" | "WATCH" | "SPECULATIVE BUY" | "STRONG BUY";
  totalScore: number;
  antiRugScore: number;
  adjustedScore: number;
  dataCompleteness: number;
  confidence: "low" | "medium" | "high";
  poolAge: number; // seconds
  passedEntryConditions: boolean;
  reason: string;
}

/**
 * Tính xác suất dựa trên các yếu tố:
 * 1. Số lượng pools mới mỗi ngày
 * 2. Tỷ lệ đạt verdict WATCH/SPECULATIVE BUY/STRONG BUY
 * 3. Tỷ lệ pass entry conditions trong 60s
 * 4. Tỷ lệ có trong top 5 sau adjusted score
 */
class InvestmentProbabilityAnalyzer {
  // Giả định dựa trên thực tế Solana DEX
  private readonly ESTIMATED_POOLS_PER_DAY = 50; // Ước tính số pool mới/ngày (có thể thay đổi)
  
  // Tỷ lệ phân bố verdict (ước tính dựa trên tiêu chí hiện tại)
  private readonly VERDICT_DISTRIBUTION = {
    REJECT: 0.40,      // 40% - Anti-rug < 8 hoặc total < 40
    IGNORE: 0.30,      // 30% - Total 40-59 nhưng không đủ tốt
    WATCH: 0.15,       // 15% - Total 40-59, có tiềm năng
    SPECULATIVE_BUY: 0.12, // 12% - Total 60-74
    STRONG_BUY: 0.03,  // 3% - Total ≥ 75
  };

  // Tỷ lệ pass entry conditions (trong 60s)
  private readonly ENTRY_PASS_RATE = {
    REJECT: 0.00,      // 0% - Không bao giờ pass
    IGNORE: 0.05,      // 5% - Rất ít pass
    WATCH: 0.30,       // 30% - Một số pass
    SPECULATIVE_BUY: 0.70, // 70% - Phần lớn pass
    STRONG_BUY: 0.90,  // 90% - Hầu hết pass
  };

  // Tỷ lệ có trong top 5 sau adjusted score
  private readonly TOP5_RATE = {
    REJECT: 0.00,
    IGNORE: 0.00,
    WATCH: 0.20,       // 20% - Một số có thể vào top 5
    SPECULATIVE_BUY: 0.60, // 60% - Phần lớn vào top 5
    STRONG_BUY: 1.00,  // 100% - Luôn vào top 5
  };

  /**
   * Tính xác suất một token đạt điều kiện đầu tư
   */
  calculateTokenProbability(verdict: string): number {
    const verdictKey = verdict.replace(" ", "_").toUpperCase() as keyof typeof this.VERDICT_DISTRIBUTION;
    const entryPass = this.ENTRY_PASS_RATE[verdictKey] || 0;
    const top5Rate = this.TOP5_RATE[verdictKey] || 0;
    
    // Xác suất = pass entry conditions AND trong top 5
    return entryPass * top5Rate;
  }

  /**
   * Tính số lượng tokens đạt điều kiện mỗi ngày
   */
  calculateDailyQualifiedTokens(): {
    byVerdict: Record<string, number>;
    totalQualified: number;
    top5Candidates: number;
  } {
    const poolsPerDay = this.ESTIMATED_POOLS_PER_DAY;
    const byVerdict: Record<string, number> = {};
    let totalQualified = 0;
    let top5Candidates = 0;

    for (const [verdict, rate] of Object.entries(this.VERDICT_DISTRIBUTION)) {
      const count = Math.floor(poolsPerDay * rate);
      byVerdict[verdict] = count;
      
      if (verdict !== "REJECT" && verdict !== "IGNORE") {
        totalQualified += count;
        
        // Tính số tokens có thể vào top 5
        const top5Rate = this.TOP5_RATE[verdict as keyof typeof this.TOP5_RATE] || 0;
        top5Candidates += Math.floor(count * top5Rate);
      }
    }

    return { byVerdict, totalQualified, top5Candidates };
  }

  /**
   * Tính xác suất có ít nhất 5 tokens đạt điều kiện trong 60s
   */
  calculateProbabilityOf5Tokens(): {
    probability: number;
    expectedTokens: number;
    analysis: string;
  } {
    const daily = this.calculateDailyQualifiedTokens();
    
    // Tính số tokens pass entry conditions trong 60s
    let expectedPassed = 0;
    for (const [verdict, count] of Object.entries(daily.byVerdict)) {
      const entryPass = this.ENTRY_PASS_RATE[verdict as keyof typeof this.ENTRY_PASS_RATE] || 0;
      expectedPassed += count * entryPass;
    }

    // Tính số tokens có trong top 5 và pass entry
    let expectedTop5AndPassed = 0;
    for (const [verdict, count] of Object.entries(daily.byVerdict)) {
      if (verdict === "REJECT" || verdict === "IGNORE") continue;
      
      const entryPass = this.ENTRY_PASS_RATE[verdict as keyof typeof this.ENTRY_PASS_RATE] || 0;
      const top5Rate = this.TOP5_RATE[verdict as keyof typeof this.TOP5_RATE] || 0;
      expectedTop5AndPassed += count * entryPass * top5Rate;
    }

    // Xác suất có ít nhất 5 tokens (sử dụng Poisson distribution)
    // P(X >= 5) = 1 - P(X < 5) = 1 - sum(P(X = k)) for k = 0..4
    const lambda = expectedTop5AndPassed; // Expected value
    const probability = this.poissonAtLeastK(lambda, 5);

    let analysis = "";
    if (probability >= 0.8) {
      analysis = "✅ Xác suất CAO - Có thể đạt 5 tokens/ngày";
    } else if (probability >= 0.5) {
      analysis = "⚠️ Xác suất TRUNG BÌNH - Có thể cần điều chỉnh tiêu chí";
    } else {
      analysis = "❌ Xác suất THẤP - Cần nới lỏng tiêu chí hoặc tăng số pools";
    }

    return {
      probability,
      expectedTokens: expectedTop5AndPassed,
      analysis,
    };
  }

  /**
   * Poisson distribution: P(X >= k)
   */
  private poissonAtLeastK(lambda: number, k: number): number {
    let sum = 0;
    for (let i = 0; i < k; i++) {
      sum += this.poissonPMF(lambda, i);
    }
    return 1 - sum;
  }

  /**
   * Poisson PMF: P(X = k) = (λ^k * e^(-λ)) / k!
   */
  private poissonPMF(lambda: number, k: number): number {
    if (lambda === 0) return k === 0 ? 1 : 0;
    const logPMF = k * Math.log(lambda) - lambda - this.logFactorial(k);
    return Math.exp(logPMF);
  }

  /**
   * Log factorial: log(n!)
   */
  private logFactorial(n: number): number {
    if (n <= 1) return 0;
    let sum = 0;
    for (let i = 2; i <= n; i++) {
      sum += Math.log(i);
    }
    return sum;
  }

  /**
   * Phân tích chi tiết với các scenario
   */
  analyzeScenarios(): void {
    console.log("\n" + "=".repeat(80));
    console.log("📊 PHÂN TÍCH XÁC SUẤT ĐẦU TƯ 5 MÃ TOKEN/NGÀY (TRONG 60s)");
    console.log("=".repeat(80));

    // Scenario 1: Với tiêu chí hiện tại
    console.log("\n📈 SCENARIO 1: Tiêu chí hiện tại (thiếu APIs)");
    console.log("-".repeat(80));
    
    const daily = this.calculateDailyQualifiedTokens();
    console.log(`\n📊 Phân bố Pools/ngày (ước tính: ${this.ESTIMATED_POOLS_PER_DAY} pools):`);
    for (const [verdict, count] of Object.entries(daily.byVerdict)) {
      const rate = this.VERDICT_DISTRIBUTION[verdict as keyof typeof this.VERDICT_DISTRIBUTION] * 100;
      console.log(`   • ${verdict.padEnd(20)}: ${count.toString().padStart(3)} pools (${rate.toFixed(1)}%)`);
    }

    console.log(`\n✅ Tổng tokens đạt verdict WATCH+: ${daily.totalQualified}`);
    console.log(`🎯 Tokens có thể vào top 5: ${daily.top5Candidates}`);

    const prob = this.calculateProbabilityOf5Tokens();
    console.log(`\n💰 Kết quả:`);
    console.log(`   • Expected tokens (pass entry + top 5): ${prob.expectedTokens.toFixed(2)}`);
    console.log(`   • Xác suất có ≥5 tokens: ${(prob.probability * 100).toFixed(1)}%`);
    console.log(`   • ${prob.analysis}`);

    // Scenario 2: Nới lỏng tiêu chí (giảm min score)
    console.log("\n\n📈 SCENARIO 2: Nới lỏng tiêu chí (min score = 35 thay vì 40)");
    console.log("-".repeat(80));
    
    const relaxedDistribution = {
      REJECT: 0.35,      // Giảm từ 40%
      IGNORE: 0.25,      // Giảm từ 30%
      WATCH: 0.25,       // Tăng từ 15%
      SPECULATIVE_BUY: 0.12,
      STRONG_BUY: 0.03,
    };

    const relaxedAnalyzer = new InvestmentProbabilityAnalyzer();
    (relaxedAnalyzer as any).VERDICT_DISTRIBUTION = relaxedDistribution;
    const relaxedProb = relaxedAnalyzer.calculateProbabilityOf5Tokens();
    console.log(`   • Expected tokens: ${relaxedProb.expectedTokens.toFixed(2)}`);
    console.log(`   • Xác suất có ≥5 tokens: ${(relaxedProb.probability * 100).toFixed(1)}%`);
    console.log(`   • ${relaxedProb.analysis}`);

    // Scenario 3: Tăng số pools (nhiều DEX hơn)
    console.log("\n\n📈 SCENARIO 3: Tăng số pools (100 pools/ngày)");
    console.log("-".repeat(80));
    
    const morePoolsAnalyzer = new InvestmentProbabilityAnalyzer();
    (morePoolsAnalyzer as any).ESTIMATED_POOLS_PER_DAY = 100;
    const morePoolsProb = morePoolsAnalyzer.calculateProbabilityOf5Tokens();
    console.log(`   • Expected tokens: ${morePoolsProb.expectedTokens.toFixed(2)}`);
    console.log(`   • Xác suất có ≥5 tokens: ${(morePoolsProb.probability * 100).toFixed(1)}%`);
    console.log(`   • ${morePoolsProb.analysis}`);

    // Scenario 4: Tăng window time (120s thay vì 60s)
    console.log("\n\n📈 SCENARIO 4: Tăng window time (120s thay vì 60s)");
    console.log("-".repeat(80));
    console.log("   • Entry pass rate tăng ~20% (nhiều thời gian hơn để pass conditions)");
    
    const longerWindowAnalyzer = new InvestmentProbabilityAnalyzer();
    (longerWindowAnalyzer as any).ENTRY_PASS_RATE = {
      REJECT: 0.00,
      IGNORE: 0.10,      // Tăng từ 5%
      WATCH: 0.40,       // Tăng từ 30%
      SPECULATIVE_BUY: 0.80, // Tăng từ 70%
      STRONG_BUY: 0.95,  // Tăng từ 90%
    };
    const longerWindowProb = longerWindowAnalyzer.calculateProbabilityOf5Tokens();
    console.log(`   • Expected tokens: ${longerWindowProb.expectedTokens.toFixed(2)}`);
    console.log(`   • Xác suất có ≥5 tokens: ${(longerWindowProb.probability * 100).toFixed(1)}%`);
    console.log(`   • ${longerWindowProb.analysis}`);

    // Tổng kết
    console.log("\n\n" + "=".repeat(80));
    console.log("🎯 KẾT LUẬN & KHUYẾN NGHỊ");
    console.log("=".repeat(80));
    console.log(`
1. Với tiêu chí hiện tại (thiếu APIs):
   • Xác suất: ${(prob.probability * 100).toFixed(1)}%
   • ${prob.probability >= 0.5 ? "✅ Có thể đạt được" : "❌ Khó đạt được"}

2. Các cách cải thiện:
   • Nới lỏng min score: 40 → 35 (tăng ${((relaxedProb.probability - prob.probability) * 100).toFixed(1)}%)
   • Tăng số pools: 50 → 100/ngày (tăng ${((morePoolsProb.probability - prob.probability) * 100).toFixed(1)}%)
   • Tăng window time: 60s → 120s (tăng ${((longerWindowProb.probability - prob.probability) * 100).toFixed(1)}%)

3. Khuyến nghị:
   • Kết hợp: Nới lỏng min score + Tăng window time
   • Hoặc: Chấp nhận 3-4 tokens/ngày thay vì 5
   • Hoặc: Đầu tư thêm vào APIs (Telegram, Twitter) để tăng data completeness
    `);
  }
}

// Chạy phân tích
const analyzer = new InvestmentProbabilityAnalyzer();
analyzer.analyzeScenarios();
