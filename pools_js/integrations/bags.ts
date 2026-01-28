export type BagsTradeResult = {
  swapTransaction: string; // base64 (versioned tx recommended)
};

/**
 * Bags API wrapper.
 * Docs: https://docs.bags.fm/api-reference/create-swap-transaction
 * Flow: 1) GET /api/v1/trade/quote to get quoteResponse, 2) POST /api/v1/trade/swap with quoteResponse + userPublicKey
 */
export async function bagsTrade(params: {
  apiKey: string;
  baseUrl?: string; // default public-api-v2
  tradePath: string; // e.g. /api/v1/trade/swap (set in env)
  inputMint: string;
  outputMint: string;
  inAmount: string; // raw amount
  fromAddress: string;
  slippageBps?: number;
}): Promise<BagsTradeResult> {
  const baseUrl = params.baseUrl || 'https://public-api-v2.bags.fm';
  const slippageBps = params.slippageBps ?? 500;

  // Step 1: Get trade quote
  const quoteUrl = new URL('/api/v1/trade/quote', baseUrl);
  quoteUrl.searchParams.set('inputMint', params.inputMint);
  quoteUrl.searchParams.set('outputMint', params.outputMint);
  quoteUrl.searchParams.set('amount', params.inAmount);
  quoteUrl.searchParams.set('slippageMode', 'manual');
  quoteUrl.searchParams.set('slippageBps', slippageBps.toString());

  const quoteRes = await fetch(quoteUrl.toString(), {
    method: 'GET',
    headers: {
      'accept': 'application/json',
      'x-api-key': params.apiKey,
    },
    signal: AbortSignal.timeout(20000),
  });

  if (!quoteRes.ok) {
    const txt = await quoteRes.text().catch(() => '');
    throw new Error(`Bags quote failed ${quoteRes.status}: ${txt.slice(0, 200)}`);
  }

  const quoteJson: any = await quoteRes.json();
  const quoteResponse = quoteJson?.response || quoteJson?.data || quoteJson;
  if (!quoteResponse) {
    throw new Error('Bags quote: missing response data');
  }

  // Step 2: Create swap transaction using quoteResponse
  const swapUrl = new URL(params.tradePath, baseUrl);
  const swapPayload = {
    quoteResponse,
    userPublicKey: params.fromAddress,
  };

  const swapRes = await fetch(swapUrl.toString(), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'x-api-key': params.apiKey,
    },
    body: JSON.stringify(swapPayload),
    signal: AbortSignal.timeout(20000),
  });

  if (!swapRes.ok) {
    const txt = await swapRes.text().catch(() => '');
    throw new Error(`Bags swap failed ${swapRes.status}: ${txt.slice(0, 200)}`);
  }

  const swapJson: any = await swapRes.json();
  const swapTransaction = swapJson?.response?.swapTransaction || swapJson?.swapTransaction || swapJson?.data?.swapTransaction;
  if (!swapTransaction || typeof swapTransaction !== 'string') {
    throw new Error('Bags swap: missing swapTransaction in response');
  }

  return { swapTransaction };
}
