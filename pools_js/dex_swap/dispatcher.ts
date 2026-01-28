import type { DirectSwapAttempt, DirectSwapParams } from "./types.js";
import { tryRaydiumDirectSwapExactIn } from "../raydium_direct_swap.js";
import { orcaDirectSwapExactIn } from "./orca.js";

// Meteora + Orca adapters will be added incrementally. For now we route only Raydium direct,
// and return unsupported for other DEXes (caller should fallback to Jupiter).

export async function tryDirectSwapExactIn(p: DirectSwapParams): Promise<DirectSwapAttempt> {
  try {
    if (p.dex === "raydium_amm" || p.dex === "raydium_clmm" || p.dex === "raydium_cpmm" || p.dex === "raydium_launchpad") {
      const r = await tryRaydiumDirectSwapExactIn({
        connection: p.connection,
        wallet: p.wallet,
        poolId: p.poolId,
        inputMint: p.inputMint,
        outputMint: p.outputMint,
        amountInRaw: p.amountInRaw,
        slippageBps: p.slippageBps,
      });
      return { ok: true, result: { dex: p.dex, poolType: r.poolType, txIds: r.txIds } };
    }

    if (p.dex === "orca") {
      const r = await orcaDirectSwapExactIn({
        connection: p.connection,
        wallet: p.wallet,
        poolId: p.poolId,
        inputMint: p.inputMint,
        amountInRaw: p.amountInRaw,
        slippageBps: p.slippageBps,
      });
      return { ok: true, result: { dex: p.dex, poolType: "WHIRLPOOL", txIds: r.txIds } };
    }

    if (p.dex === "meteora_dlmm") {
      // Lazy import Meteora SDKs to avoid crashing the bot on startup if the SDK has ESM export issues.
      try {
        const m = await import("./meteora.js");
        const r = await m.meteoraDlmmDirectSwapExactIn({
          connection: p.connection,
          wallet: p.wallet,
          poolId: p.poolId,
          inputMint: p.inputMint,
          outputMint: p.outputMint,
          amountInRaw: p.amountInRaw,
          slippageBps: p.slippageBps,
        });
        return { ok: true, result: { dex: p.dex, poolType: "DLMM", txIds: r.txIds } };
      } catch (e: any) {
        return { ok: false, reason: "failed", error: `meteora_dlmm direct swap failed: ${e?.message || String(e)}` };
      }
    }

    if (p.dex === "meteora_amm" || p.dex === "meteora_damm_v2" || p.dex === "meteora_dbc") {
      try {
        const m = await import("./meteora.js");
        const r = await m.meteoraAmmDirectSwapExactIn({
          connection: p.connection,
          wallet: p.wallet,
          poolId: p.poolId,
          inputMint: p.inputMint,
          amountInRaw: p.amountInRaw,
          slippageBps: p.slippageBps,
        });
        return { ok: true, result: { dex: p.dex, poolType: "DYNAMIC_AMM", txIds: r.txIds } };
      } catch (e: any) {
        return { ok: false, reason: "failed", error: `meteora_amm direct swap failed: ${e?.message || String(e)}` };
      }
    }

    // Try vendor-solana-trade as a catch-all adapter for remaining markets (pumpfun/pumpswap/heaven/sugar/boop/moonshot etc.)
    try {
      const v = await import("./vendor_solana_trade.js");
      // Use dex id or fallback label-like string to map
      const market = v.mapDexLabelToVendorMarket(String(p.dex));
      if (!market) return { ok: false, reason: "unsupported", error: `direct swap not implemented for dex=${p.dex}` };

      // Vendor expects token amount in human units; we can't infer decimals here reliably.
      // So this vendor path is intended to be called from higher-level sell/buy wrappers that know decimals.
      return { ok: false, reason: "unsupported", error: `vendor adapter requires human amount; call vendorBuildAndSend directly` };
    } catch (e: any) {
      return { ok: false, reason: "unsupported", error: `direct swap not implemented for dex=${p.dex}` };
    }
  } catch (e: any) {
    return { ok: false, reason: "failed", error: e?.message || String(e) };
  }
}

