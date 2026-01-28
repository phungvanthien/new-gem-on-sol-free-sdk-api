import { PublicKey, clusterApiUrl } from "@solana/web3.js";
import dotenv from "dotenv";

// Load env explicitly (some runners don't auto-load dotenv/config).
// Allow choosing a specific env file via ENV_FILE (e.g. "all-dex.env").
// Fallback behavior (when ENV_FILE not set):
// - Prefer ".env" if it exists
// - Else prefer "all-dex.env" if it exists
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveEnvFile(): string {
  const explicit = process.env.ENV_FILE;
  if (explicit && explicit.trim().length > 0) return explicit.trim();

  // Try local files relative to this module (Windows-compatible path resolution)
  const envPath = path.join(__dirname, ".env");
  if (fs.existsSync(envPath)) return ".env";

  const allDexPath = path.join(__dirname, "all-dex.env");
  if (fs.existsSync(allDexPath)) return "all-dex.env";

  // Default to ".env" (dotenv will no-op if missing)
  return ".env";
}

const ENV_FILE = resolveEnvFile();
const envFilePath = path.join(__dirname, ENV_FILE);
dotenv.config({
  path: envFilePath,
  override: true,
});

export const RAYDIUM_AUTHORITY = new PublicKey("5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1")
export const RAYDIUM_POOL = new PublicKey("675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8")
export const WRAPPED_SOL = "So11111111111111111111111111111111111111112"
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" // USDC on Solana

// Program IDs sourced from MadgicDev/solana-trade (src/helpers/program-ids.ts)
// Ref: https://github.com/MadgicDev/solana-trade
export const RAYDIUM_CLMM_PROGRAM = new PublicKey("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK")
export const RAYDIUM_CPMM_PROGRAM = new PublicKey("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C")
export const RAYDIUM_LAUNCHPAD_PROGRAM = new PublicKey("LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj")

export const METEORA_AMM_PROGRAM = new PublicKey("Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB")
export const METEORA_DLMM_PROGRAM = new PublicKey("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo")
export const METEORA_DAMM_V2_PROGRAM = new PublicKey("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG")
export const METEORA_DBC_PROGRAM = new PublicKey("dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN")

export const ORCA_WHIRLPOOL_PROGRAM = new PublicKey("whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc")
export const PUMPFUN_PROGRAM = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P")
export const PUMPSWAP_PROGRAM = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA")

export const MOONSHOT_PROGRAM = new PublicKey("MoonCVVNZFSYkqNXP6bxHLPL6QQJiMagDL3qcqUQTrG")
export const HEAVEN_PROGRAM = new PublicKey("HEAVENoP2qxoeuF8Dj2oT1GHEnu49U5mJYkdeC8BAX2o")
export const SUGAR_PROGRAM = new PublicKey("deus4Bvftd5QKcEkE5muQaWGWDoma8GrySvPFrBPjhS")
export const BOOP_FUN_PROGRAM = new PublicKey("boop8hVGQGqehUK2iVEMEnMrL5RbjywRzHKBmBE7ry4")

const mode = (process.env.MODE || "FULL").toUpperCase();
const isMVP = mode === "MVP";
const resolvedUsePolling = isMVP ? (process.env.MVP_USE_POLLING || "1") : (process.env.USE_POLLING || "1");
const resolvedRpcRps = isMVP ? (process.env.MVP_RPC_RPS || "1") : (process.env.RPC_RPS || "10");
const resolvedEnableDexes = isMVP ? (process.env.MVP_ENABLE_DEXES || "raydium") : (process.env.ENABLE_DEXES || "raydium");

export const Config = {
    MODE: mode,
    RPC_CONNECTION: process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta"),
    // Websocket endpoint (strongly recommended to use a private provider to avoid 429)
    WSS_CONNECTION: process.env.WSS_CONNECTION || "wss://api.mainnet-beta.solana.com",
    BOT_TOKEN: process.env.BOT_TOKEN || "",
    CHANNEL_ID: process.env.CHANNEL_ID || "",
    DASHBOARD_CHANNEL_ID: process.env.DASHBOARD_CHANNEL_ID || process.env.Dashboard_channel_id || "",
    SMART_MONEY_CHANNEL_ID: process.env.Smart_money_channel_id || process.env.SMART_MONEY_CHANNEL_ID || "",
    PRIVATE_NODE: process.env.PRIVATE_NODE || "",
    ENABLE_DEXES: resolvedEnableDexes,
    SOURCE_FILTER: (process.env.SOURCE_FILTER || "").toLowerCase(),
    MVP_ENABLE_DEXES: process.env.MVP_ENABLE_DEXES || resolvedEnableDexes,
    // If set to 1, allows enabling multi-dex even on public RPC.
    FORCE_MULTI_DEX: process.env.FORCE_MULTI_DEX || "0",
    // If set to 1, use HTTP polling instead of websocket subscriptions (more stable under WS 429).
    USE_POLLING: resolvedUsePolling,
    MVP_USE_POLLING: process.env.MVP_USE_POLLING || resolvedUsePolling,
    // Global HTTP RPC requests per second (applied via in-app limiter)
    RPC_RPS: resolvedRpcRps,
    MVP_RPC_RPS: process.env.MVP_RPC_RPS || resolvedRpcRps,
    // Timezone for time display (e.g., 'Asia/Ho_Chi_Minh', 'UTC', 'America/New_York'). Default: UTC
    TIMEZONE: process.env.TIMEZONE || "UTC",
    // Enable/disable heartbeat messages (set to '0' to disable)
    HEARTBEAT_ENABLED: process.env.HEARTBEAT_ENABLED !== "0",
    MIN_POOL_AGE_SEC: parseInt(process.env.MIN_POOL_AGE_SEC || "0", 10),
    SCORING_SOFTEN_FACTOR: Math.max(0, Math.min(1, parseFloat(process.env.SCORING_SOFTEN_FACTOR || "0"))),
    FIRST_BUYERS_MIN_SCORE: Math.max(
        0,
        Math.min(
            15,
            parseFloat(process.env.FIRST_BUYERS_MIN_SCORE || "1")
        )
    ),
    COMMUNITY_MIN_SCORE: Math.max(
        0,
        Math.min(
            10,
            parseFloat(process.env.COMMUNITY_MIN_SCORE || "1")
        )
    ),
    TOKENOMICS_MIN_SCORE: Math.max(
        0,
        Math.min(
            10,
            parseFloat(process.env.TOKENOMICS_MIN_SCORE || "1")
        )
    ),
    // Auto-trading configuration
    TRADING_ENABLED: process.env.TRADING_ENABLED === "1",
    // Pause only BUYs (sell/portfolio/monitor still work). Default: enabled.
    TRADING_BUY_ENABLED: (process.env.TRADING_BUY_ENABLED || "1") !== "0",
    TRADING_PRIVATE_KEY: process.env.TRADING_PRIVATE_KEY || "",
    TRADING_POSITION_SIZE: parseFloat(process.env.TRADING_POSITION_SIZE || "0.1"), // SOL per trade
    TRADING_MAX_POSITIONS: parseInt(process.env.TRADING_MAX_POSITIONS || "3", 10),
    TRADING_DAILY_LOSS_LIMIT: parseFloat(process.env.TRADING_DAILY_LOSS_LIMIT || "0.2"), // SOL
    TRADING_COOLDOWN_MINUTES: parseInt(process.env.TRADING_COOLDOWN_MINUTES || "30", 10),
    // Safety: before buying, ensure we can get a SELL quote (token -> SOL) for a small portion.
    // Helps avoid "buyable but not sellable" due to no route / no liquidity.
    PRECHECK_SELL_ROUTE: (process.env.PRECHECK_SELL_ROUTE || "1") !== "0",
    // Portion of expected received tokens (in bps) used for the precheck sell quote. Default: 5% (500 bps)
    PRECHECK_SELL_BPS: parseInt(process.env.PRECHECK_SELL_BPS || "500", 10),
    // Minimum raw token amount used for precheck sell quote (avoid 0 due to rounding). Default: 1
    PRECHECK_SELL_MIN_RAW: BigInt(process.env.PRECHECK_SELL_MIN_RAW || "1"),
    USE_UX_ALERT_FORMAT: process.env.USE_UX_ALERT_FORMAT || "0",
    USE_UX_ALERT_FORMAT_V2: process.env.USE_UX_ALERT_FORMAT_V2 || "0",
    DEV_REPUTATION_MIN_SCORE: Math.max(
        0,
        Math.min(
            10,
            parseFloat(process.env.DEV_REPUTATION_MIN_SCORE || "2")
        )
    ),
}

export function truncateAddress(address: string) {
    if (address.length <= 14) {
        return address;
    } else {
        let prefix = address.slice(0, 6);
        let suffix = address.slice(-6);
        let dots = '*'.repeat(5);
        return prefix + dots + suffix;
    }
}

export const calculatePercentage = (totalSupply: number, userHoldings: number | any) => {
    const percentage = (userHoldings / totalSupply) * 100;
    return percentage.toFixed(2)
}

export const formatTokenSupply = (tokenSupply: number) => {
    if (tokenSupply >= 1e15) {
        return (tokenSupply / 1e15).toFixed(2) + "Q";
    } else if (tokenSupply >= 1e12) {
        return (tokenSupply / 1e12).toFixed(2) + "T";
    } else if (tokenSupply >= 1e9) {
        return (tokenSupply / 1e9).toFixed(2) + "B";
    } else if (tokenSupply >= 1e6) {
        return (tokenSupply / 1e6).toFixed(2) + "M";
    } else if (tokenSupply >= 1000) {
        return (tokenSupply / 1000).toFixed(2) + "k";
    } else {
        return tokenSupply.toString();
    }
}

export const checkValues = (tokenAmount: number, price: number) => {
    return (tokenAmount * price).toLocaleString(undefined, { maximumFractionDigits: 2 })
}

export const checkTokenPrice = (base: number, quote: number, price: number) => {
    return (quote / base) * price
}


type UiTokenAmount = {
    amount: string,
    decimals: number,
    uiAmount: number,
    uiAmountString: string
}

export type TokenInfo = {
    accountIndex: number,
    mint: string,
    owner: string,
    programId: string,
    uiTokenAmount: UiTokenAmount
}