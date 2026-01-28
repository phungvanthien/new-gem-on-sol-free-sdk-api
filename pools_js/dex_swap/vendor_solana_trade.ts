import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";

// Import vendor builder + constants directly from the vendor folder (TS sources).
import { buildTransaction } from "../../vendor-solana-trade/src/builder.js";
import { markets as VendorMarkets, swapDirection as VendorDirection } from "../../vendor-solana-trade/src/helpers/constants.js";

export type VendorMarket =
  | typeof VendorMarkets.PUMP_FUN
  | typeof VendorMarkets.PUMP_SWAP
  | typeof VendorMarkets.RAYDIUM_AMM
  | typeof VendorMarkets.RAYDIUM_CLMM
  | typeof VendorMarkets.RAYDIUM_CPMM
  | typeof VendorMarkets.RAYDIUM_LAUNCHPAD
  | typeof VendorMarkets.METEORA_DLMM
  | typeof VendorMarkets.METEORA_DAMM_V1
  | typeof VendorMarkets.METEORA_DAMM_V2
  | typeof VendorMarkets.METEORA_DBC
  | typeof VendorMarkets.ORCA_WHIRLPOOL
  | typeof VendorMarkets.MOONIT
  | typeof VendorMarkets.HEAVEN
  | typeof VendorMarkets.SUGAR
  | typeof VendorMarkets.BOOP_FUN;

export function mapDexLabelToVendorMarket(label: string): VendorMarket | null {
  const s = (label || "").toLowerCase();
  if (s.includes("pump") && s.includes("swap")) return VendorMarkets.PUMP_SWAP;
  if (s.includes("pump")) return VendorMarkets.PUMP_FUN;
  if (s.includes("raydium") && s.includes("clmm")) return VendorMarkets.RAYDIUM_CLMM;
  if (s.includes("raydium") && s.includes("cpmm")) return VendorMarkets.RAYDIUM_CPMM;
  if (s.includes("raydium") && s.includes("launch")) return VendorMarkets.RAYDIUM_LAUNCHPAD;
  if (s.includes("raydium")) return VendorMarkets.RAYDIUM_AMM;
  if (s.includes("whirlpool") || s.includes("orca")) return VendorMarkets.ORCA_WHIRLPOOL;
  if (s.includes("meteora") && s.includes("dlmm")) return VendorMarkets.METEORA_DLMM;
  if (s.includes("meteora") && s.includes("dbc")) return VendorMarkets.METEORA_DBC;
  if (s.includes("meteora") && (s.includes("damm") || s.includes("v2"))) return VendorMarkets.METEORA_DAMM_V2;
  if (s.includes("meteora") && (s.includes("v1") || s.includes("damm"))) return VendorMarkets.METEORA_DAMM_V1;
  if (s.includes("meteora")) return VendorMarkets.METEORA_DAMM_V2;
  if (s.includes("moon")) return VendorMarkets.MOONIT; // vendor uses MOONIT market
  if (s.includes("heaven")) return VendorMarkets.HEAVEN;
  if (s.includes("sugar")) return VendorMarkets.SUGAR;
  if (s.includes("boop")) return VendorMarkets.BOOP_FUN;
  return null;
}

export async function vendorBuildAndSend(params: {
  connection: Connection;
  wallet: Keypair;
  market: VendorMarket;
  direction: "buy" | "sell";
  mint: string;
  // For buy: SOL amount; for sell: token amount (human units)
  amount: number;
  slippageBps: number;
  poolId?: string | null;
  priorityFeeSol?: number;
}): Promise<{ txIds: string[]; builtTx?: Transaction }> {
  const {
    connection,
    wallet,
    market,
    direction,
    mint,
    amount,
    slippageBps,
    poolId,
    priorityFeeSol = 0.0001,
  } = params;

  const slippageFraction = Math.max(0, Math.min(1, slippageBps / 10_000));

  const tx = await buildTransaction({
    connection,
    market,
    direction: direction === "buy" ? VendorDirection.BUY : VendorDirection.SELL,
    wallet,
    mint: new PublicKey(mint),
    poolAddress: poolId ? new PublicKey(poolId) : undefined,
    amount,
    slippage: slippageFraction,
    priorityFeeSol,
  } as any);

  const latest = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = latest.blockhash;
  tx.feePayer = wallet.publicKey;
  tx.sign(wallet);

  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
  return { txIds: [sig], builtTx: tx };
}

