import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GEM_STATS_FILE = path.join(__dirname, "gem_stats.json");
const MAX_ENTRIES = 200;

export interface GemStatEntry {
  tokenMint: string;
  tokenName?: string;
  symbol?: string;
  source?: string;
  priceUsd?: number;
  liquidityUsd?: number;
  marketCapUsd?: number;
  supply?: number;
  topHolderPercent?: number;
  gemScore?: number;
  verdict?: string;
  ageMinutes?: number;
  recordedAt?: number;
}

export function readEntries(): GemStatEntry[] {
  try {
    if (!fs.existsSync(GEM_STATS_FILE)) return [];
    const raw = fs.readFileSync(GEM_STATS_FILE, "utf-8");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return [];
  } catch (error: any) {
    console.warn(`⚠️ Unable to read gem stats file: ${error.message}`);
    return [];
  }
}

export function appendGemStat(entry: GemStatEntry) {
  try {
    const now = Date.now();
    const payload: GemStatEntry = { recordedAt: now, ...entry };
    const entries = readEntries();
    entries.push(payload);
    if (entries.length > MAX_ENTRIES) {
      entries.splice(0, entries.length - MAX_ENTRIES);
    }
    fs.writeFileSync(GEM_STATS_FILE, JSON.stringify(entries, null, 2), "utf-8");
  } catch (error: any) {
    console.warn(`⚠️ Failed to save gem stats: ${error.message}`);
  }
}

export function getLatestStat(tokenMint: string): GemStatEntry | undefined {
  const entries = readEntries();
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].tokenMint === tokenMint) return entries[i];
  }
  return undefined;
}

export interface GemComparisonResult {
  tokenMint: string;
  recorded?: GemStatEntry;
  gemScoreDelta?: number;
  priceUsdDelta?: number;
  priceUsdChangePercent?: number;
  liquidityDelta?: number;
  liquidityChangePercent?: number;
}

export function compareWithRecorded(
  tokenMint: string,
  current: { gemScore?: number; priceUsd?: number; liquidityUsd?: number }
): GemComparisonResult {
  const recorded = getLatestStat(tokenMint);
  if (!recorded) return { tokenMint };
  const result: GemComparisonResult = { tokenMint, recorded };
  if (typeof current.gemScore === "number" && typeof recorded.gemScore === "number") {
    result.gemScoreDelta = current.gemScore - recorded.gemScore;
  }
  if (typeof current.priceUsd === "number" && typeof recorded.priceUsd === "number") {
    result.priceUsdDelta = current.priceUsd - recorded.priceUsd;
    if (recorded.priceUsd !== 0) {
      result.priceUsdChangePercent = ((current.priceUsd - recorded.priceUsd) / recorded.priceUsd) * 100;
    }
  }
  if (typeof current.liquidityUsd === "number" && typeof recorded.liquidityUsd === "number") {
    result.liquidityDelta = current.liquidityUsd - recorded.liquidityUsd;
    if (recorded.liquidityUsd !== 0) {
      result.liquidityChangePercent = ((current.liquidityUsd - recorded.liquidityUsd) / recorded.liquidityUsd) * 100;
    }
  }
  result.priceUsdChangePercent = Number.isFinite(result.priceUsdChangePercent ?? NaN)
    ? result.priceUsdChangePercent
    : undefined;
  result.liquidityChangePercent = Number.isFinite(result.liquidityChangePercent ?? NaN)
    ? result.liquidityChangePercent
    : undefined;
  return result;
}
