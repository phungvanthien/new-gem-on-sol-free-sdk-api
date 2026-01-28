/**
 * Daily Token Selector
 * 
 * Selects top 5 tokens per day for investment (0.05 SOL each)
 * Adjusts scoring for missing API data (Telegram, Twitter)
 */

import { GemScoreResult } from "./gemScoreEngine.js";

export interface TokenCandidate {
  tokenMint: string;
  tokenSymbol: string;
  tokenName: string;
  poolAddress: string;
  source: string;
  gemScore: GemScoreResult;
  timestamp: number;
  adjustedScore: number; // Score adjusted for missing data
  dataCompleteness: number; // 0-1, how complete the data is
  confidence: "low" | "medium" | "high";
}

class DailyTokenSelector {
  private candidates: Map<string, TokenCandidate> = new Map();
  private dailyTrades: Set<string> = new Set(); // Track tokens bought today
  private lastResetDate: string = this.getCurrentDate();
  private maxDailyTrades: number = 5;
  private positionSize: number = 0.05; // SOL per token

  /**
   * Get current date string (YYYY-MM-DD)
   */
  private getCurrentDate(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  /**
   * Reset daily counters if it's a new day
   */
  private checkAndResetDaily() {
    const currentDate = this.getCurrentDate();
    if (currentDate !== this.lastResetDate) {
      console.log(`📅 New day detected - resetting daily counters (${this.lastResetDate} -> ${currentDate})`);
      this.dailyTrades.clear();
      this.candidates.clear();
      this.lastResetDate = currentDate;
    }
  }

  /**
   * Calculate data completeness score (0-1)
   * Higher score = more complete data
   */
  private calculateDataCompleteness(gemScore: GemScoreResult): number {
    const modules = [
      gemScore.scores.anti_rug > 0,
      gemScore.scores.meme_strength > 0,
      gemScore.scores.early_traction > 0,
      gemScore.scores.liquidity_volume > 0,
      gemScore.scores.dev_deployer > 0,
      gemScore.scores.community_quality > 0, // Often 0 due to missing Telegram API
      gemScore.scores.tokenomics > 0,
    ];

    const modulesWithData = modules.filter(Boolean).length;
    const totalModules = modules.length;
    
    // Weight: Community Quality is often missing, so don't penalize too much
    // If community_quality is 0 but other modules have data, still consider it complete
    const adjustedModules = modulesWithData;
    const adjustedTotal = totalModules - 1; // Exclude community_quality from penalty
    
    return adjustedModules / adjustedTotal;
  }

  /**
   * Calculate adjusted score accounting for missing data
   * 
   * Strategy:
   * - If data completeness < 0.7, apply penalty
   * - If community_quality = 0 (missing Telegram API), don't penalize (expected)
   * - If early_traction = 0, apply small penalty (important metric)
   * - If anti_rug < 8, reject regardless
   */
  private calculateAdjustedScore(gemScore: GemScoreResult, dataCompleteness: number): number {
    let adjustedScore = gemScore.total_score;

    // Critical: Reject if anti-rug is too low
    if (gemScore.scores.anti_rug < 8) {
      return 0; // Hard reject
    }

    // Penalty for low data completeness (but not for missing community_quality alone)
    if (dataCompleteness < 0.7) {
      // Missing multiple important modules
      const penalty = (0.7 - dataCompleteness) * 10; // Max 7 point penalty
      adjustedScore -= penalty;
    }

    // Bonus for high confidence
    if (gemScore.confidence_level === "high") {
      adjustedScore += 2; // Small bonus
    } else if (gemScore.confidence_level === "low") {
      adjustedScore -= 3; // Penalty for low confidence
    }

    // Ensure adjusted score doesn't exceed 100
    return Math.max(0, Math.min(100, adjustedScore));
  }

  /**
   * Add a token candidate for consideration
   */
  addCandidate(
    tokenMint: string,
    tokenSymbol: string,
    tokenName: string,
    poolAddress: string,
    source: string,
    gemScore: GemScoreResult
  ): void {
    this.checkAndResetDaily();

    // Skip if already bought today
    if (this.dailyTrades.has(tokenMint)) {
      return;
    }

    // Skip if verdict is REJECT or IGNORE
    if (gemScore.verdict === "REJECT" || gemScore.verdict === "IGNORE") {
      return;
    }

    // Skip if adjusted score would be too low
    const dataCompleteness = this.calculateDataCompleteness(gemScore);
    const adjustedScore = this.calculateAdjustedScore(gemScore, dataCompleteness);

    if (adjustedScore < 40) {
      return; // Below minimum threshold
    }

    const candidate: TokenCandidate = {
      tokenMint,
      tokenSymbol,
      tokenName,
      poolAddress,
      source,
      gemScore,
      timestamp: Date.now(),
      adjustedScore,
      dataCompleteness,
      confidence: gemScore.confidence_level,
    };

    // Keep only the best candidate per token (if we see it multiple times)
    const existing = this.candidates.get(tokenMint);
    if (!existing || adjustedScore > existing.adjustedScore) {
      this.candidates.set(tokenMint, candidate);
    }
  }

  /**
   * Get top N candidates sorted by adjusted score
   */
  getTopCandidates(n: number = 5): TokenCandidate[] {
    this.checkAndResetDaily();

    const candidates = Array.from(this.candidates.values())
      .filter(c => !this.dailyTrades.has(c.tokenMint)) // Exclude already bought
      .sort((a, b) => {
        // Primary sort: adjusted score (descending)
        if (b.adjustedScore !== a.adjustedScore) {
          return b.adjustedScore - a.adjustedScore;
        }
        // Secondary sort: data completeness (descending)
        if (b.dataCompleteness !== a.dataCompleteness) {
          return b.dataCompleteness - a.dataCompleteness;
        }
        // Tertiary sort: confidence (high > medium > low)
        const confidenceOrder = { high: 3, medium: 2, low: 1 };
        return confidenceOrder[b.confidence] - confidenceOrder[a.confidence];
      });

    return candidates.slice(0, n);
  }

  /**
   * Mark a token as bought today
   */
  markAsBought(tokenMint: string): void {
    this.checkAndResetDaily();
    this.dailyTrades.add(tokenMint);
    this.candidates.delete(tokenMint); // Remove from candidates
  }

  /**
   * Check if we can buy more tokens today
   */
  canBuyMore(): boolean {
    this.checkAndResetDaily();
    return this.dailyTrades.size < this.maxDailyTrades;
  }

  /**
   * Get remaining daily trades
   */
  getRemainingTrades(): number {
    this.checkAndResetDaily();
    return Math.max(0, this.maxDailyTrades - this.dailyTrades.size);
  }

  /**
   * Get daily statistics
   */
  getDailyStats(): {
    boughtToday: number;
    remaining: number;
    candidatesInQueue: number;
    topCandidates: TokenCandidate[];
  } {
    this.checkAndResetDaily();
    return {
      boughtToday: this.dailyTrades.size,
      remaining: this.getRemainingTrades(),
      candidatesInQueue: this.candidates.size,
      topCandidates: this.getTopCandidates(10), // Get top 10 for display
    };
  }

  /**
   * Set max daily trades (default: 5)
   */
  setMaxDailyTrades(max: number): void {
    this.maxDailyTrades = max;
  }

  /**
   * Set position size (default: 0.05 SOL)
   */
  setPositionSize(size: number): void {
    this.positionSize = size;
  }

  /**
   * Get position size
   */
  getPositionSize(): number {
    return this.positionSize;
  }
}

// Singleton instance
export const dailyTokenSelector = new DailyTokenSelector();
