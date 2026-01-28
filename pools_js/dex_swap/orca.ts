import BN from "bn.js";
import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { Percentage } from "@orca-so/common-sdk";
import {
  WhirlpoolContext,
  buildWhirlpoolClient,
  swapQuoteByInputToken,
} from "@orca-so/whirlpools-sdk";

/**
 * Orca Whirlpools direct swap (exact-in) for a specific whirlpool address.
 * `poolId` must be the Whirlpool address.
 */
export async function orcaDirectSwapExactIn(params: {
  connection: Connection;
  wallet: Keypair;
  poolId: string;
  inputMint: string;
  amountInRaw: bigint;
  slippageBps: number;
}): Promise<{ txIds: string[] }> {
  const { connection, wallet, poolId, inputMint, amountInRaw, slippageBps } = params;

  const anchorWallet = new Wallet(wallet);
  const provider = new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" });
  const ctx = WhirlpoolContext.withProvider(provider);
  const client = buildWhirlpoolClient(ctx);

  const whirlpool = await client.getPool(new PublicKey(poolId));
  const slippage = Percentage.fromFraction(slippageBps, 10_000);
  const quote = await swapQuoteByInputToken(
    whirlpool,
    new PublicKey(inputMint),
    new BN(amountInRaw.toString()),
    slippage,
    ctx.program.programId,
    ctx.fetcher
  );

  // Use the pool's swap() builder, then build+send.
  const builder = await (whirlpool as any).swap(quote as any, wallet.publicKey);
  const built = await (builder as any).build?.();
  const tx = built?.transaction;
  if (!tx) throw new Error("Orca swap: builder.build() returned no transaction");

  tx.feePayer = wallet.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
  tx.sign(wallet);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
  return { txIds: [sig] };
}

