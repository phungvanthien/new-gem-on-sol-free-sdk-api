import { VersionedTransaction } from '@solana/web3.js';

export type GmgnSwapRoute = {
  swapTransaction: string; // base64
  lastValidBlockHeight?: number;
};

export async function gmgnGetSwapRoute(params: {
  xRouteKey: string;
  tokenIn: string;
  tokenOut: string;
  inAmount: string; // raw amount (lamports / token raw)
  fromAddress: string;
  slippage: number; // doc uses e.g. 0.5 (percent)
  isAntiMev?: boolean;
  feeSol?: number;
}): Promise<GmgnSwapRoute> {
  const {
    xRouteKey,
    tokenIn,
    tokenOut,
    inAmount,
    fromAddress,
    slippage,
    isAntiMev,
    feeSol,
  } = params;

  const url = new URL('https://gmgn.ai/defi/router/v1/sol/tx/get_swap_route');
  url.searchParams.set('token_in_address', tokenIn);
  url.searchParams.set('token_out_address', tokenOut);
  url.searchParams.set('in_amount', inAmount);
  url.searchParams.set('from_address', fromAddress);
  url.searchParams.set('slippage', String(slippage));
  if (isAntiMev !== undefined) url.searchParams.set('is_anti_mev', isAntiMev ? '1' : '0');
  if (feeSol !== undefined) url.searchParams.set('fee', String(feeSol));

  const res = await fetch(url.toString(), {
    headers: {
      'x-route-key': xRouteKey,
      accept: 'application/json',
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`GMGN get_swap_route failed ${res.status}: ${txt.slice(0, 200)}`);
  }
  const j: any = await res.json();
  if (j?.code !== 0) throw new Error(`GMGN get_swap_route error: ${j?.msg || 'unknown'}`);

  const rawTx = j?.data?.raw_tx;
  const swapTransaction = rawTx?.swapTransaction;
  const lastValidBlockHeight = rawTx?.lastValidBlockHeight;

  if (!swapTransaction || typeof swapTransaction !== 'string') {
    throw new Error('GMGN get_swap_route: missing raw_tx.swapTransaction');
  }

  return {
    swapTransaction,
    lastValidBlockHeight: typeof lastValidBlockHeight === 'number' ? lastValidBlockHeight : undefined,
  };
}

export async function gmgnSubmitSignedTx(params: {
  signedTxBase64: string;
}): Promise<{ hash: string }> {
  const res = await fetch('https://gmgn.ai/txproxy/v1/send_transaction', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ chain: 'sol', signedTx: params.signedTxBase64 }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`GMGN send_transaction failed ${res.status}: ${txt.slice(0, 200)}`);
  }
  const j: any = await res.json();
  const hash = j?.data?.hash;
  if (!hash || typeof hash !== 'string') throw new Error('GMGN send_transaction: missing data.hash');
  return { hash };
}

export async function gmgnGetTxStatus(params: {
  xRouteKey: string;
  hash: string;
  lastValidBlockHeight?: number;
}): Promise<{ success: boolean; expired: boolean; failed: boolean }> {
  const url = new URL('https://gmgn.ai/defi/router/v1/sol/tx/get_transaction_status');
  url.searchParams.set('hash', params.hash);
  if (params.lastValidBlockHeight !== undefined) {
    url.searchParams.set('last_valid_height', String(params.lastValidBlockHeight));
  }

  const res = await fetch(url.toString(), {
    headers: { 'x-route-key': params.xRouteKey, accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`GMGN get_transaction_status failed ${res.status}: ${txt.slice(0, 200)}`);
  }
  const j: any = await res.json();
  const d = j?.data || {};
  return {
    success: !!d.success,
    expired: !!d.expired,
    failed: !!d.failed,
  };
}

export async function gmgnBuildSignAndSend(params: {
  xRouteKey: string;
  walletSigner: { publicKey: { toString(): string }; sign: (tx: VersionedTransaction) => void };
  tokenIn: string;
  tokenOut: string;
  inAmount: string;
  slippage: number;
  isAntiMev?: boolean;
  feeSol?: number;
}): Promise<{ txid?: string; gmgnHash: string }> {
  const route = await gmgnGetSwapRoute({
    xRouteKey: params.xRouteKey,
    tokenIn: params.tokenIn,
    tokenOut: params.tokenOut,
    inAmount: params.inAmount,
    fromAddress: params.walletSigner.publicKey.toString(),
    slippage: params.slippage,
    isAntiMev: params.isAntiMev,
    feeSol: params.feeSol,
  });

  const swapTransactionBuf = Buffer.from(route.swapTransaction, 'base64');
  const tx = VersionedTransaction.deserialize(swapTransactionBuf);
  params.walletSigner.sign(tx);
  const signedTxBase64 = Buffer.from(tx.serialize()).toString('base64');

  const submitted = await gmgnSubmitSignedTx({ signedTxBase64 });

  // We don't always get the Solana signature directly from GMGN. We poll GMGN status.
  const started = Date.now();
  while (Date.now() - started < 70_000) {
    const st = await gmgnGetTxStatus({
      xRouteKey: params.xRouteKey,
      hash: submitted.hash,
      lastValidBlockHeight: route.lastValidBlockHeight,
    });
    if (st.success) return { gmgnHash: submitted.hash };
    if (st.failed) throw new Error('GMGN tx failed');
    if (st.expired) throw new Error('GMGN tx expired');
    await new Promise((r) => setTimeout(r, 1000));
  }

  return { gmgnHash: submitted.hash };
}
