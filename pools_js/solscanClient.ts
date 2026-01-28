const SOLSCAN_BASE_URL = process.env.SOLSCAN_BASE_URL || "https://public-api.solscan.io";
const SOLSCAN_CACHE_MS = parseInt(process.env.SOLSCAN_CACHE_MS || "45000", 10);
type SolscanCacheEntry = { ts: number; data: any | null };
const solscanCache = new Map<string, SolscanCacheEntry>();

async function solscanFetch(path: string): Promise<any | null> {
  const key = `${path}`;
  const now = Date.now();
  const cached = solscanCache.get(key);
  if (cached && now - cached.ts < SOLSCAN_CACHE_MS) {
    return cached.data;
  }

  try {
    const res = await fetch(`${SOLSCAN_BASE_URL}${path}`, {
      headers: {
        accept: "application/json",
      },
    });
    if (!res.ok) {
      solscanCache.set(key, { ts: now, data: null });
      return null;
    }
    const body = await res.json();
    solscanCache.set(key, { ts: now, data: body });
    return body;
  } catch (error) {
    solscanCache.set(key, { ts: now, data: null });
    return null;
  }
}

export async function fetchSolscanTokenMeta(mint: string): Promise<any | null> {
  const body = await solscanFetch(`/token/meta?tokenAddress=${mint}`);
  if (!body) return null;
  return body?.data || body;
}

export async function fetchSolscanAccountTokens(wallet: string): Promise<any[] | null> {
  const body = await solscanFetch(`/account/tokens?account=${wallet}`);
  if (!body) return null;
  return body?.data || body;
}

export async function fetchSolscanTransaction(txHash: string): Promise<any | null> {
  if (!txHash) return null;
  const body = await solscanFetch(`/transaction/${txHash}`);
  if (!body) return null;
  return body?.data || body;
}

export async function fetchSolscanTokenHolders(tokenAddress: string): Promise<any | null> {
  if (!tokenAddress) return null;
  const body = await solscanFetch(`/token/holders?tokenAddress=${tokenAddress}`);
  if (!body) return null;
  return body?.data || body;
}

export async function fetchSolscanTokenTransfers(
  tokenAddress: string,
  limit = 20
): Promise<any[] | null> {
  if (!tokenAddress) return null;
  const body = await solscanFetch(
    `/token/transfer?tokenAddress=${tokenAddress}&limit=${limit}`
  );
  if (!body) return null;
  return body?.data || body;
}
