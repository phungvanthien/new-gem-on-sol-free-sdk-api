import { Connection, Keypair } from "@solana/web3.js";

export type DexId =
  | "raydium_amm"
  | "raydium_clmm"
  | "raydium_cpmm"
  | "raydium_launchpad"
  | "orca"
  | "meteora_amm"
  | "meteora_dlmm"
  | "meteora_damm_v2"
  | "meteora_dbc"
  | "pumpfun"
  | "pumpswap"
  | "moonshot"
  | "heaven"
  | "sugar"
  | "boop_fun"
  | "unknown";

export type DirectSwapParams = {
  connection: Connection;
  wallet: Keypair;
  dex: DexId;
  poolId: string; // program-specific pool account id
  inputMint: string;
  outputMint: string;
  amountInRaw: bigint;
  slippageBps: number;
};

export type DirectSwapResult = {
  dex: DexId;
  poolType?: string;
  txIds: string[];
};

export type DirectSwapAttempt = {
  ok: boolean;
  result?: DirectSwapResult;
  error?: string;
  reason?: "unsupported" | "failed" | "bad_pool_id";
};

