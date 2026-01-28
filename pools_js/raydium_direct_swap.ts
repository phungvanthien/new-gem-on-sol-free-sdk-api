import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { Raydium, TxVersion } from "@raydium-io/raydium-sdk-v2";
import { PoolUtils } from "@raydium-io/raydium-sdk-v2";
import { fetchMultipleMintInfos } from "@raydium-io/raydium-sdk-v2";

const WSOL_MINT = new PublicKey("So11111111111111111111111111111111111111112");

let raydiumCache:
  | {
      connKey: string;
      owner: string;
      raydium: Raydium;
    }
  | null = null;

async function getRaydium(connection: Connection, wallet: Keypair): Promise<Raydium> {
  const connKey = (connection as any)?._rpcEndpoint || "rpc";
  const owner = wallet.publicKey.toBase58();
  if (raydiumCache && raydiumCache.connKey === connKey && raydiumCache.owner === owner) return raydiumCache.raydium;

  const raydium = await Raydium.load({
    connection,
    owner: wallet,
    // Avoid extra API/token list loading – we only need on-chain pool data.
    disableLoadToken: true,
    disableFeatureCheck: true,
    // V0 transactions are generally safer for larger instruction sets.
    blockhashCommitment: "confirmed",
  });

  raydiumCache = { connKey, owner, raydium };
  return raydium;
}

export type DirectSwapResult = {
  txIds: string[];
  poolType: "AMM" | "CLMM" | "CPMM";
};

export async function tryRaydiumDirectSwapExactIn(params: {
  connection: Connection;
  wallet: Keypair;
  poolId: string;
  inputMint: string;
  outputMint: string; // usually WSOL
  amountInRaw: bigint;
  slippageBps: number;
}): Promise<DirectSwapResult> {
  const { connection, wallet, poolId, inputMint, outputMint, amountInRaw, slippageBps } = params;
  const raydium = await getRaydium(connection, wallet);

  const inputMintPk = new PublicKey(inputMint);
  const outputMintPk = new PublicKey(outputMint);
  const amountIn = new BN(amountInRaw.toString());
  const slippage = Math.max(0, Math.min(0.99, slippageBps / 10_000));

  // 1) Try AMM (v4/v5)
  try {
    const { poolInfo, poolKeys } = await raydium.liquidity.getPoolInfoFromRpc({ poolId });
    const computed = raydium.liquidity.computeAmountOut({
      poolInfo: poolInfo as any,
      mintIn: inputMintPk,
      mintOut: outputMintPk,
      amountIn,
      slippage,
    });
    const minOut = computed.minAmountOut;
    const tx = await raydium.liquidity.swap<TxVersion.V0>({
      poolInfo,
      poolKeys,
      amountIn,
      amountOut: minOut,
      inputMint,
      fixedSide: "in",
      txVersion: TxVersion.V0,
      config: {
        associatedOnly: true,
        inputUseSolBalance: inputMintPk.equals(WSOL_MINT),
        outputUseSolBalance: outputMintPk.equals(WSOL_MINT),
      },
    });
    const executed = await (tx as any).execute?.({ sequentially: true });
    if (!executed?.txIds?.length) throw new Error("AMM execute() returned no txIds");
    return { txIds: executed.txIds, poolType: "AMM" };
  } catch {
    // continue
  }

  // 2) Try CLMM
  try {
    const { poolInfo, computePoolInfo, tickData } = await raydium.clmm.getPoolInfoFromRpc(poolId);
    const epochInfo = await raydium.fetchEpochInfo();
    const tickArrayCache = (tickData as any)?.[poolId] || {};

    const computed = PoolUtils.computeAmountOut({
      poolInfo: computePoolInfo,
      tickArrayCache,
      baseMint: inputMintPk,
      epochInfo,
      amountIn,
      slippage,
      catchLiquidityInsufficient: true,
    });

    const minOutAmount: BN =
      (computed as any)?.minAmountOut?.amount ??
      (computed as any)?.minAmountOut ??
      new BN("0");

    const remainingAccounts: PublicKey[] = (computed as any)?.remainingAccounts || [];

    const tx = await raydium.clmm.swap<TxVersion.V0>({
      poolInfo,
      inputMint: inputMintPk,
      amountIn,
      amountOutMin: minOutAmount,
      observationId: computePoolInfo.observationId,
      ownerInfo: { useSOLBalance: inputMintPk.equals(WSOL_MINT) },
      remainingAccounts,
      txVersion: TxVersion.V0,
    });
    const executed = await (tx as any).execute?.({ sequentially: true });
    if (!executed?.txIds?.length) throw new Error("CLMM execute() returned no txIds");
    return { txIds: executed.txIds, poolType: "CLMM" };
  } catch {
    // continue
  }

  // 3) Try CPMM
  try {
    const { poolInfo, rpcData } = await raydium.cpmm.getPoolInfoFromRpc(poolId);
    // Build mintInfos from chain to compute swap result.
    const mintInfos = await fetchMultipleMintInfos({
      connection,
      mints: [new PublicKey(poolInfo.mintA.address), new PublicKey(poolInfo.mintB.address)],
    } as any);
    const computePools = raydium.cpmm.toComputePoolInfos({
      pools: { [poolId]: rpcData as any },
      mintInfos,
    });
    const poolCompute = computePools[poolId];
    if (!poolCompute) throw new Error("CPMM compute pool missing");

    const outMint = outputMintPk.toBase58();
    const calc = raydium.cpmm.computeSwapAmount({
      pool: poolCompute,
      amountIn,
      outputMint: outMint,
      slippage,
      swapBaseIn: inputMintPk.toBase58() === poolInfo.mintA.address,
    });

    const tx = await raydium.cpmm.swap<TxVersion.V0>({
      poolInfo,
      baseIn: inputMintPk.toBase58() === poolInfo.mintA.address,
      inputAmount: amountIn,
      swapResult: { inputAmount: calc.amountIn, outputAmount: calc.amountOut },
      slippage,
      txVersion: TxVersion.V0,
    });
    const executed = await (tx as any).execute?.({ sequentially: true });
    if (!executed?.txIds?.length) throw new Error("CPMM execute() returned no txIds");
    return { txIds: executed.txIds, poolType: "CPMM" };
  } catch (e: any) {
    throw new Error(`Direct Raydium swap failed (poolId=${poolId}): ${e?.message || String(e)}`);
  }
}

