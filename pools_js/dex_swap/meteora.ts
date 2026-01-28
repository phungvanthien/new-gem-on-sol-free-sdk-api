import BN from "bn.js";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { Wallet, AnchorProvider } from "@coral-xyz/anchor";

import DLMM from "@meteora-ag/dlmm";
import AmmImpl from "@meteora-ag/dynamic-amm-sdk";

/**
 * Meteora DLMM direct swap (exact-in).
 * `poolId` must be the DLMM LB Pair address.
 */
export async function meteoraDlmmDirectSwapExactIn(params: {
  connection: Connection;
  wallet: Keypair;
  poolId: string;
  inputMint: string;
  outputMint: string;
  amountInRaw: bigint;
  slippageBps: number;
}): Promise<{ txIds: string[] }> {
  const { connection, wallet, poolId, inputMint, outputMint, amountInRaw, slippageBps } = params;
  const dlmm = await DLMM.create(connection, new PublicKey(poolId));

  // Determine direction (swapForY means swap X -> Y)
  const xMint = dlmm.lbPair.tokenXMint.toBase58();
  const yMint = dlmm.lbPair.tokenYMint.toBase58();
  const swapForY = inputMint === xMint && outputMint === yMint;
  const swapForX = inputMint === yMint && outputMint === xMint;
  if (!swapForY && !swapForX) {
    throw new Error(`DLMM pool mint mismatch: pool has X=${xMint} Y=${yMint}, got in=${inputMint} out=${outputMint}`);
  }

  const binArrays = await dlmm.getBinArrayForSwap(swapForY, 12);
  const quote = dlmm.swapQuote(new BN(amountInRaw.toString()), swapForY, new BN(slippageBps), binArrays, true, 8);

  const tx = await dlmm.swap({
    inToken: new PublicKey(inputMint),
    outToken: new PublicKey(outputMint),
    inAmount: new BN(amountInRaw.toString()),
    minOutAmount: quote.minOutAmount,
    lbPair: new PublicKey(poolId),
    user: wallet.publicKey,
    binArraysPubkey: quote.binArraysPubkey as any,
  });

  tx.feePayer = wallet.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
  tx.sign(wallet);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
  return { txIds: [sig] };
}

/**
 * Meteora Dynamic AMM direct swap (exact-in).
 * `poolId` must be the Dynamic AMM pool address.
 */
export async function meteoraAmmDirectSwapExactIn(params: {
  connection: Connection;
  wallet: Keypair;
  poolId: string;
  inputMint: string;
  amountInRaw: bigint;
  slippageBps: number;
}): Promise<{ txIds: string[] }> {
  const { connection, wallet, poolId, inputMint, amountInRaw, slippageBps } = params;

  // SDK uses Anchor provider patterns; create a provider with our wallet but we only need it indirectly.
  const provider = new AnchorProvider(connection, new Wallet(wallet), { commitment: "confirmed" });
  const pool = await AmmImpl.create(provider.connection, new PublicKey(poolId));

  const slippagePct = Math.max(0, Math.min(50, slippageBps / 100)); // bps -> percent (2 decimals)
  const quote = pool.getSwapQuote(new PublicKey(inputMint), new BN(amountInRaw.toString()), slippagePct);

  const tx = await pool.swap(wallet.publicKey, new PublicKey(inputMint), new BN(amountInRaw.toString()), quote.minSwapOutAmount);
  tx.feePayer = wallet.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
  tx.sign(wallet);

  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
  return { txIds: [sig] };
}

