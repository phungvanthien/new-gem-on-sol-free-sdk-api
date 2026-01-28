/**
 * Gem Confirmation Tracker
 * Tracks gems sent to main channel and re-checks them after 10 minutes
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { GemScoreV2Result } from "./gemScoreEngineV2.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIRMATION_TRACKER_FILE = path.join(__dirname, "gem_confirmation_tracker.json");

export interface InitialGemState {
  tokenMint: string;
  tokenName?: string;
  symbol?: string;
  source?: string;
  priceUsd?: number;
  liquidityUsd?: number;
  marketCapUsd?: number;
  supply?: number;
  gemScore: number;
  scoreBreakdown: {
    antiRug: number;
    firstBuyers: number;
    earlyTraction: number;
    holderCurve: number;
    sniperRisk: number;
    devReputation: number;
    exitSafety: number;
    narrative: number;
    communityQuality: number;
    tokenomics: number;
  };
  recordedAt: number;
  channelId: string; // Channel where initial alert was sent
}

export function readEntries(): InitialGemState[] {
  try {
    if (!fs.existsSync(CONFIRMATION_TRACKER_FILE)) return [];
    const raw = fs.readFileSync(CONFIRMATION_TRACKER_FILE, "utf-8");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error: any) {
    console.warn(`⚠️ Failed to load confirmation tracker: ${error.message}`);
    return [];
  }
}

function saveTracker(entries: InitialGemState[]) {
  try {
    fs.writeFileSync(CONFIRMATION_TRACKER_FILE, JSON.stringify(entries, null, 2), "utf-8");
  } catch (error: any) {
    console.warn(`⚠️ Failed to save confirmation tracker: ${error.message}`);
  }
}

/**
 * Record initial gem state when alert is sent to main channel
 */
export function recordInitialGemState(
  gemScore: GemScoreV2Result,
  tokenMint: string,
  tokenName: string | undefined,
  symbol: string | undefined,
  source: string | undefined,
  priceUsd: number | undefined,
  liquidityUsd: number | undefined,
  marketCapUsd: number | undefined,
  supply: number | undefined,
  channelId: string
) {
  const entries = readEntries();
  
  const state: InitialGemState = {
    tokenMint,
    tokenName,
    symbol,
    source,
    priceUsd,
    liquidityUsd,
    marketCapUsd,
    supply,
    gemScore: gemScore.totalScore,
    scoreBreakdown: {
      antiRug: gemScore.breakdown.antiRug.score,
      firstBuyers: gemScore.breakdown.firstBuyers.score,
      earlyTraction: gemScore.breakdown.earlyTraction.score,
      holderCurve: gemScore.breakdown.holderCurve.score,
      sniperRisk: gemScore.breakdown.sniperRisk.score,
      devReputation: gemScore.breakdown.devReputation.score,
      exitSafety: gemScore.breakdown.exitSafety.score,
      narrative: gemScore.breakdown.narrative.score,
      communityQuality: gemScore.breakdown.communityQuality.score,
      tokenomics: gemScore.breakdown.tokenomics.score,
    },
    recordedAt: Date.now(),
    channelId,
  };

  entries.push(state);
  
  // Keep only last 500 entries
  if (entries.length > 500) {
    entries.splice(0, entries.length - 500);
  }

  saveTracker(entries);
}

/**
 * Get gems that need confirmation check (10 minutes old)
 */
export function getGemsForConfirmationCheck(channelId: string): InitialGemState[] {
  const entries = readEntries();
  const now = Date.now();
  const TEN_MINUTES_MS = 10 * 60 * 1000;
  
  return entries.filter((entry) => {
    const age = now - entry.recordedAt;
    // Check between 10-11 minutes (1 minute window)
    return (
      entry.channelId === channelId &&
      age >= TEN_MINUTES_MS &&
      age < TEN_MINUTES_MS + 60 * 1000
    );
  });
}

/**
 * Remove confirmed gem from tracker (to avoid re-checking)
 */
export function removeFromTracker(tokenMint: string) {
  const entries = readEntries();
  const filtered = entries.filter((e) => e.tokenMint !== tokenMint);
  saveTracker(filtered);
}

/**
 * Check if all confirmation conditions are met
 */
export interface ConfirmationCheckResult {
  confirmed: boolean;
  reasons: string[];
  scoreDelta?: number;
  priceChangePercent?: number;
  allCategoriesImproved: boolean;
}

export function checkConfirmationConditions(
  initial: InitialGemState,
  current: GemScoreV2Result,
  currentPriceUsd?: number
): ConfirmationCheckResult {
  const reasons: string[] = [];
  let confirmed = true;

  // Condition 1: Total GemScore must be strictly greater (REMOVED: >= 70 requirement)
  const scoreDelta = current.totalScore - initial.gemScore;
  if (scoreDelta <= 0) {
    confirmed = false;
    reasons.push(`Score not improved: ${initial.gemScore} -> ${current.totalScore}`);
  }

  // Condition 3: Every category must show positive growth
  const categories = [
    { name: "antiRug", initial: initial.scoreBreakdown.antiRug, current: current.breakdown.antiRug.score },
    { name: "firstBuyers", initial: initial.scoreBreakdown.firstBuyers, current: current.breakdown.firstBuyers.score },
    { name: "earlyTraction", initial: initial.scoreBreakdown.earlyTraction, current: current.breakdown.earlyTraction.score },
    { name: "holderCurve", initial: initial.scoreBreakdown.holderCurve, current: current.breakdown.holderCurve.score },
    { name: "sniperRisk", initial: initial.scoreBreakdown.sniperRisk, current: current.breakdown.sniperRisk.score },
    { name: "devReputation", initial: initial.scoreBreakdown.devReputation, current: current.breakdown.devReputation.score },
    { name: "exitSafety", initial: initial.scoreBreakdown.exitSafety, current: current.breakdown.exitSafety.score },
    { name: "narrative", initial: initial.scoreBreakdown.narrative, current: current.breakdown.narrative.score },
    { name: "communityQuality", initial: initial.scoreBreakdown.communityQuality, current: current.breakdown.communityQuality.score },
    { name: "tokenomics", initial: initial.scoreBreakdown.tokenomics, current: current.breakdown.tokenomics.score },
  ];

  const allCategoriesImproved = categories.every((cat) => cat.current > cat.initial);
  if (!allCategoriesImproved) {
    confirmed = false;
    const failedCategories = categories
      .filter((cat) => cat.current <= cat.initial)
      .map((cat) => cat.name);
    reasons.push(`Categories not improved: ${failedCategories.join(", ")}`);
  }

  // Condition 4: Price must be higher
  let priceChangePercent: number | undefined;
  if (typeof currentPriceUsd === "number" && typeof initial.priceUsd === "number" && initial.priceUsd > 0) {
    priceChangePercent = ((currentPriceUsd - initial.priceUsd) / initial.priceUsd) * 100;
    if (currentPriceUsd <= initial.priceUsd) {
      confirmed = false;
      reasons.push(`Price not higher: $${initial.priceUsd} -> $${currentPriceUsd}`);
    }
  } else if (typeof currentPriceUsd !== "number" || typeof initial.priceUsd !== "number") {
    confirmed = false;
    reasons.push("Price data unavailable");
  }

  return {
    confirmed,
    reasons,
    scoreDelta,
    priceChangePercent,
    allCategoriesImproved,
  };
}
