import dotenv from "dotenv";

// Load env (prefer all-dex.env next to this script)
dotenv.config({ path: new URL("all-dex.env", import.meta.url).pathname, override: true });

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

type PoolItem = {
  source: string;
  createdAtUtc: Date;
  name: string;
  symbol: string;
  mint: string;
  poolAddress: string;
};

type AthPoint = {
  initialSol: number;
  initialAtUtc: Date;
  athSol: number;
  athAtUtc: Date;
  samples: number;
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOG_FILE = path.join(__dirname, 'logs', 'bot.out.log');
const OUT_MD = path.join(__dirname, 'time_to_ath_report.md');
const OUT_JSON = path.join(__dirname, 'time_to_ath_rows.json');

function parseCreatedUtc(s: string): Date | null {
  // Example: "01/21/2026, 04:42:49 (UTC)"
  const cleaned = s.replace('(UTC)', '').trim();
  const m = cleaned.match(/^(\d{2})\/(\d{2})\/(\d{4}),\s*(\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [_, mm, dd, yyyy, HH, MM, SS] = m;
  const dt = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd), Number(HH), Number(MM), Number(SS)));
  if (!Number.isFinite(dt.getTime())) return null;
  return dt;
}

function extractMintFromLinks(block: string): string | null {
  const m1 = block.match(/birdeye\.so\/token\/([A-Za-z0-9]{32,44})\?chain=solana/);
  if (m1) return m1[1];
  const m2 = block.match(/outputCurrency=([A-Za-z0-9]{32,44})&fixed=in/);
  if (m2) return m2[1];
  const m3 = block.match(/dexscreener\.com\/solana\/([A-Za-z0-9]{32,44})/);
  if (m3) return m3[1];
  return null;
}

function extractPoolAddress(block: string): string | null {
  const m = block.match(/🏊 Pool Address:\s*<code>([A-Za-z0-9]{32,44})<\/code>/);
  return m ? m[1] : null;
}

function extractSource(block: string): string | null {
  const m = block.match(/^\[Source:\s*([^\]]+)\]/m);
  return m ? m[1].trim() : null;
}

function extractNameSymbol(block: string): { name: string; symbol: string } {
  const m = block.match(/\n([^\n]+?)\s*→\s*\(([^\)]+)\)\n/);
  if (m) return { name: m[1].trim(), symbol: m[2].trim() };
  return { name: '', symbol: '' };
}

function extractCreated(block: string): Date | null {
  const m = block.match(/⏰ Time created:\s*([^\n]+)/);
  if (!m) return null;
  return parseCreatedUtc(m[1].trim());
}

function splitBlocks(text: string): string[] {
  const parts = text.split(/\n(?=\[Source: )/g);
  return parts.filter((p) => p.includes('[Source:'));
}

function parseFirstN(logText: string, n: number): PoolItem[] {
  const blocks = splitBlocks(logText);
  const out: PoolItem[] = [];
  const seen = new Set<string>();

  for (const b of blocks) {
    const source = extractSource(b);
    const createdAtUtc = extractCreated(b);
    const poolAddress = extractPoolAddress(b);
    const mint = extractMintFromLinks(b);
    const { name, symbol } = extractNameSymbol(b);

    if (!source || !createdAtUtc || !poolAddress || !mint) continue;
    if (seen.has(mint)) continue;
    seen.add(mint);

    out.push({ source, createdAtUtc, name, symbol, mint, poolAddress });
    if (out.length >= n) break;
  }
  return out;
}

function msToHuman(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const w = idx - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

function histogram(valuesMs: number[], bins: { label: string; maxMs: number }[]): string {
  const counts = new Array(bins.length).fill(0);
  for (const v of valuesMs) {
    const i = bins.findIndex((b) => v <= b.maxMs);
    if (i >= 0) counts[i] += 1;
  }
  const max = Math.max(1, ...counts);
  const lines: string[] = [];
  for (let i = 0; i < bins.length; i++) {
    const barLen = Math.round((counts[i] / max) * 30);
    const bar = '█'.repeat(barLen);
    lines.push(`${bins[i].label.padEnd(10)} | ${bar} ${counts[i]}`);
  }
  return lines.join('\n');
}

function getHeliusApiKeyFromRpcUrl(rpcUrl: string): string {
  try {
    const u = new URL(rpcUrl);
    return u.searchParams.get('api-key') || '';
  } catch {
    return '';
  }
}

type HeliusTx = {
  signature?: string;
  timestamp?: number;
  tokenTransfers?: Array<{
    mint?: string;
    tokenAmount?: number;
    fromUserAccount?: string;
    toUserAccount?: string;
    fromTokenAccount?: string;
    toTokenAccount?: string;
  }>;
  nativeTransfers?: Array<{
    amount?: number; // lamports
    fromUserAccount?: string;
    toUserAccount?: string;
  }>;
};

function computePriceSolFromHeliusTx(tx: HeliusTx, poolAddress: string, tokenMint: string): number | null {
  const tokenTransfers = Array.isArray(tx.tokenTransfers) ? tx.tokenTransfers : [];
  const nativeTransfers = Array.isArray(tx.nativeTransfers) ? tx.nativeTransfers : [];

  const mintTransfers = tokenTransfers.filter((t) => (t.mint || '') === tokenMint);
  if (mintTransfers.length === 0) return null;

  let tokenOut = 0; // pool -> user
  let tokenIn = 0; // user -> pool

  for (const t of mintTransfers) {
    const from = String(t.fromUserAccount || t.fromTokenAccount || '');
    const to = String(t.toUserAccount || t.toTokenAccount || '');
    const amt = Number(t.tokenAmount);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    if (from === poolAddress) tokenOut += amt;
    if (to === poolAddress) tokenIn += amt;
  }

  let solIn = 0; // user -> pool
  let solOut = 0; // pool -> user
  for (const n of nativeTransfers) {
    const from = String(n.fromUserAccount || '');
    const to = String(n.toUserAccount || '');
    const lamports = Number(n.amount);
    if (!Number.isFinite(lamports) || lamports <= 0) continue;

    if (to === poolAddress) solIn += lamports / 1e9;
    if (from === poolAddress) solOut += lamports / 1e9;
  }

  // BUY: pool sends tokenOut, receives solIn
  if (tokenOut > 0 && solIn > 0) {
    return solIn / tokenOut;
  }

  // SELL: pool receives tokenIn, sends solOut
  if (tokenIn > 0 && solOut > 0) {
    return solOut / tokenIn;
  }

  return null;
}

async function fetchHeliusAth(params: {
  poolAddress: string;
  tokenMint: string;
  createdAtUtc: Date;
  rpcUrl: string;
  maxTx?: number;
}): Promise<AthPoint | null> {
  const { poolAddress, tokenMint, createdAtUtc, rpcUrl, maxTx = 5000 } = params;
  const apiKey = getHeliusApiKeyFromRpcUrl(rpcUrl);
  if (!apiKey) {
    throw new Error('Helius api-key not found in RPC_CONNECTION (expected ?api-key=...)');
  }

  const base = new URL(`https://api.helius.xyz/v0/addresses/${poolAddress}/transactions`);
  base.searchParams.set('api-key', apiKey);

  let before: string | undefined = undefined;
  let scanned = 0;
  let samples = 0;

  let bestPriceSol = -Infinity;
  let bestAt = 0;

  let initialPriceSol: number | null = null;
  let initialAt = 0;

  while (scanned < maxTx) {
    const url = new URL(base.toString());
    url.searchParams.set('limit', '100');
    if (before) url.searchParams.set('before', before);

    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(20000),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Helius tx fetch failed ${res.status}: ${txt.slice(0, 200)}`);
    }

    const txs: HeliusTx[] = (await res.json()) as any;
    if (!Array.isArray(txs) || txs.length === 0) break;

    for (const tx of txs) {
      scanned += 1;
      const ts = Number(tx.timestamp);
      if (!Number.isFinite(ts)) continue;

      const whenMs = ts * 1000;
      if (whenMs < createdAtUtc.getTime()) {
        // reached earlier-than-open txs; stop outer loop
        scanned = maxTx;
        break;
      }

      const priceSol = computePriceSolFromHeliusTx(tx, poolAddress, tokenMint);
      if (priceSol == null) continue;
      if (!Number.isFinite(priceSol) || priceSol <= 0) continue;

      samples += 1;

      if (initialPriceSol == null) {
        initialPriceSol = priceSol;
        initialAt = ts;
      }

      if (priceSol > bestPriceSol) {

        bestPriceSol = priceSol;
        bestAt = ts;
      }
    }

    const lastSig = String((txs[txs.length - 1] as any)?.signature || '');
    if (!lastSig || lastSig.length < 10) break;
    before = lastSig;

    await new Promise((r) => setTimeout(r, 120));
  }

  if (!(bestPriceSol > 0) || !(bestAt > 0) || !(initialPriceSol != null && initialPriceSol > 0) || !(initialAt > 0)) return null;
  return { initialSol: initialPriceSol, initialAtUtc: new Date(initialAt * 1000), athSol: bestPriceSol, athAtUtc: new Date(bestAt * 1000), samples };
}

async function fetchSolUsd(): Promise<number | null> {
  try {
    const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd', {
      signal: AbortSignal.timeout(15000),
      headers: { accept: 'application/json' },
    });
    if (!r.ok) return null;
    const j: any = await r.json();
    const usd = Number(j?.solana?.usd);
    return Number.isFinite(usd) && usd > 0 ? usd : null;
  } catch {
    return null;
  }
}

async function main() {
  const logText = fs.existsSync(LOG_FILE) ? fs.readFileSync(LOG_FILE, 'utf-8') : '';
  const targets = parseFirstN(logText, 200);

  const startedAt = new Date();
  const rpcUrl = process.env.RPC_CONNECTION || '';

  const solUsd = await fetchSolUsd();

  const rows: Array<
    PoolItem & { initialSol?: number; initialUsd?: number; initialAtUtc?: Date; athSol?: number; athUsd?: number; athAtUtc?: Date; dtMs?: number; multiple?: number; samples?: number; note?: string }
  > = [];

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    try {
      const ath = await fetchHeliusAth({
        poolAddress: t.poolAddress,
        tokenMint: t.mint,
        createdAtUtc: t.createdAtUtc,
        rpcUrl,
        maxTx: 5000,
      });

      if (!ath) {
        rows.push({ ...t, note: 'No swap-derived prices from Helius txs (or not enough tx history)' });
      } else {
        const dtMs = ath.athAtUtc.getTime() - t.createdAtUtc.getTime();
        const athUsd = solUsd ? ath.athSol * solUsd : undefined;
        const initialUsd = solUsd ? ath.initialSol * solUsd : undefined;
        const multiple = ath.initialSol > 0 ? ath.athSol / ath.initialSol : undefined;
        rows.push({ ...t, initialSol: ath.initialSol, initialUsd, initialAtUtc: ath.initialAtUtc, athSol: ath.athSol, athUsd, athAtUtc: ath.athAtUtc, dtMs, multiple, samples: ath.samples });
      }
    } catch (e: any) {
      rows.push({ ...t, note: e?.message || String(e) });
    }

    if ((i + 1) % 10 === 0) console.log(`Progress ${i + 1}/${targets.length}`);
    await new Promise((r) => setTimeout(r, 120));
  }

  const ok = rows.filter((r) => typeof r.dtMs === 'number' && Number.isFinite(r.dtMs) && typeof r.multiple === 'number' && Number.isFinite(r.multiple));
  const values = ok.map((r) => r.dtMs!).sort((a, b) => a - b);
  const multiples = ok.map((r) => r.multiple!).sort((a, b) => a - b);

  const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN;
  const avgX = multiples.length ? multiples.reduce((a, b) => a + b, 0) / multiples.length : NaN;
  const med = percentile(values, 0.5);
  const medX = percentile(multiples, 0.5);
  const p90 = percentile(values, 0.9);
  const p90X = percentile(multiples, 0.9);
  const p95 = percentile(values, 0.95);
  const p95X = percentile(multiples, 0.95);

  const bins = [
    { label: '0-5m', maxMs: 5 * 60 * 1000 },
    { label: '5-15m', maxMs: 15 * 60 * 1000 },
    { label: '15-30m', maxMs: 30 * 60 * 1000 },
    { label: '30-60m', maxMs: 60 * 60 * 1000 },
    { label: '1-3h', maxMs: 3 * 60 * 60 * 1000 },
    { label: '3-6h', maxMs: 6 * 60 * 60 * 1000 },
    { label: '6-12h', maxMs: 12 * 60 * 60 * 1000 },
    { label: '12-24h', maxMs: 24 * 60 * 60 * 1000 },
    { label: '>24h', maxMs: Number.POSITIVE_INFINITY },
  ];

  const md: string[] = [];
  md.push(`# Time-to-ATH Report (first ${Math.min(200, targets.length)} pools)`);
  md.push('');
  md.push(`**Generated:** ${startedAt.toISOString()}`);
  md.push('');
  md.push('## Data source');
  md.push('- **Pool discovery**: parsed from `pools_js/logs/bot.out.log` (lines containing `[Source:]`, `Time created`, token mint link, and `Pool Address`).');
  md.push('- **ATH (price + timestamp)**: computed from Helius enhanced transactions for `poolAddress` (swap-derived price from SOL/token transfers).');
  md.push(`- **SOL/USD** (optional): CoinGecko current spot at report generation (${solUsd ? solUsd.toFixed(2) : 'N/A'} USD).`);
  md.push('');

  if (!rpcUrl.includes('api-key=')) {
    md.push('## ⚠️ Missing Helius api-key');
    md.push('Không thấy `api-key` trong `RPC_CONNECTION`. Cần RPC Helius dạng:');
    md.push('');
    md.push('```');
    md.push('RPC_CONNECTION=https://mainnet.helius-rpc.com/?api-key=YOUR_KEY');
    md.push('```');
    md.push('');
  }

  md.push('## Summary');
  md.push(`- **Pools found in log**: ${targets.length}`);
  md.push(`- **Pools with ATH computed**: ${ok.length}`);
  md.push(`- **Average time to ATH**: ${Number.isFinite(avg) ? msToHuman(avg) : 'N/A'}`);
  md.push(`- **Average ATH multiple (ATH / initial)**: ${Number.isFinite(avgX) ? avgX.toFixed(2) + 'x' : 'N/A'}`);
  md.push(`- **Median time to ATH**: ${Number.isFinite(med) ? msToHuman(med) : 'N/A'}`);
  md.push(`- **Median ATH multiple**: ${Number.isFinite(medX) ? medX.toFixed(2) + 'x' : 'N/A'}`);
  md.push(`- **P90 (time)**: ${Number.isFinite(p90) ? msToHuman(p90) : 'N/A'}`);
  md.push(`- **P90 (multiple)**: ${Number.isFinite(p90X) ? p90X.toFixed(2) + 'x' : 'N/A'}`);
  md.push(`- **P95 (time)**: ${Number.isFinite(p95) ? msToHuman(p95) : 'N/A'}`);
  md.push(`- **P95 (multiple)**: ${Number.isFinite(p95X) ? p95X.toFixed(2) + 'x' : 'N/A'}`);
  md.push('');

  md.push('## Histogram (time from pool open → ATH)');
  md.push('');
  md.push('```text');
  md.push(histogram(values, bins));
  md.push('```');
  md.push('');
  md.push('## ATH multiple distribution (Initial → ATH)');
  md.push('');
  md.push('| Range (x) | Count | Percent | Avg time-to-ATH |');
  md.push('|---|---:|---:|---|');

  const multRanges: Array<{ label: string; minX: number; maxX: number }> = [
    { label: '≤1x', minX: Number.NEGATIVE_INFINITY, maxX: 1 },
    { label: '1–2x', minX: 1, maxX: 2 },
    { label: '2–5x', minX: 2, maxX: 5 },
    { label: '5–10x', minX: 5, maxX: 10 },
    { label: '10–20x', minX: 10, maxX: 20 },
    { label: '20–50x', minX: 20, maxX: 50 },
    { label: '50–100x', minX: 50, maxX: 100 },
    { label: '100–500x', minX: 100, maxX: 500 },
    { label: '>500x', minX: 500, maxX: Number.POSITIVE_INFINITY },
  ];

  for (const r of multRanges) {
    const bucket = ok.filter((x) => (x.multiple as number) > r.minX && (x.multiple as number) <= r.maxX);
    const count = bucket.length;
    const pct = ok.length ? (count / ok.length) * 100 : 0;
    const avgMsBucket = count ? bucket.reduce((acc, x) => acc + (x.dtMs as number), 0) / count : NaN;
    const avgHuman = Number.isFinite(avgMsBucket) ? msToHuman(avgMsBucket) : 'N/A';
    md.push(`| ${r.label} | ${count} | ${pct.toFixed(2)}% | ${avgHuman} |`);
  }
  md.push('');

  md.push('## Sample rows (first 50)');
  md.push('');
  md.push('| # | Source | Token | Mint | Pool | Open (UTC) | Initial (UTC) | ATH (UTC) | Time-to-ATH | Initial (SOL) | ATH (SOL) | ATH x | Samples | Note |');
  md.push('|---:|---|---|---|---|---|---|---|---|---:|---:|---:|---:|---|');

  const sample = rows.slice(0, 50);
  for (let i = 0; i < sample.length; i++) {
    const r = sample[i];
    const token = `${r.name || ''} (${r.symbol || ''})`.trim();
    const open = r.createdAtUtc.toISOString();
    const athAt = r.athAtUtc ? r.athAtUtc.toISOString() : '';
    const dt = typeof r.dtMs === 'number' ? msToHuman(r.dtMs) : '';
    const initialAt = r.initialAtUtc ? r.initialAtUtc.toISOString() : '';
    const initialSol = typeof r.initialSol === 'number' ? r.initialSol.toFixed(12) : '';
    const athSol = typeof r.athSol === 'number' ? r.athSol.toFixed(12) : '';
    const mult = typeof r.multiple === 'number' ? r.multiple.toFixed(2) + 'x' : '';
    const samplesN = typeof r.samples === 'number' ? String(r.samples) : '';
    const note = (r.note || '').replace(/\|/g, '/');
    md.push(`| ${i + 1} | ${r.source} | ${token} | \`${r.mint}\` | \`${r.poolAddress}\` | ${open} | ${initialAt} | ${athAt} | ${dt} | ${initialSol} | ${athSol} | ${mult} | ${samplesN} | ${note} |`);
  }

  md.push('');
  md.push('## Reproducibility');
  md.push('- Script: `pools_js/report_time_to_ath.ts`');
  md.push(`- Log file: \`${LOG_FILE}\``);
  md.push(`- Output: \`${OUT_MD}\``);

  fs.writeFileSync(OUT_MD, md.join('\n'), 'utf-8');
  // Also write full computed rows for downstream analysis
  fs.writeFileSync(OUT_JSON, JSON.stringify({ generatedAt: startedAt.toISOString(), rows }, null, 2), 'utf-8');
  console.log('Wrote', OUT_JSON);
  console.log('Wrote', OUT_MD);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
