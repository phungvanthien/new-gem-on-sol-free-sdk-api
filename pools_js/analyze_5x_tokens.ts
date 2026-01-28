import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

type Row = {
  source: string;
  createdAtUtc: string;
  name: string;
  symbol: string;
  mint: string;
  poolAddress: string;
  initialSol?: number;
  initialAtUtc?: string;
  athSol?: number;
  athAtUtc?: string;
  dtMs?: number;
  multiple?: number;
  samples?: number;
  note?: string;
};

type LogInfo = {
  quoteSol?: number;
  mintAuthority?: string; // 'No'/'Yes'/...
  freezeAuthority?: string;
  mutableMeta?: string;
  topHolders?: number[]; // percents
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JSON_FILE = path.join(__dirname, 'time_to_ath_rows.json');
const LOG_FILE = path.join(__dirname, 'logs', 'bot.out.log');
const OUT_MD = path.join(__dirname, 'time_to_ath_5x_insights.md');

function parseLogBlocks(text: string): string[] {
  return text.split(/\n(?=\[Source: )/g).filter((p) => p.includes('[Source:'));
}

function extractMint(block: string): string | null {
  const m1 = block.match(/birdeye\.so\/token\/([A-Za-z0-9]{32,44})\?chain=solana/);
  if (m1) return m1[1];
  const m2 = block.match(/outputCurrency=([A-Za-z0-9]{32,44})&fixed=in/);
  if (m2) return m2[1];
  const m3 = block.match(/dexscreener\.com\/solana\/([A-Za-z0-9]{32,44})/);
  if (m3) return m3[1];
  return null;
}

function parsePercent(s: string): number | null {
  const m = s.match(/\((\d+(?:\.\d+)?)%\)/);
  if (!m) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : null;
}

function extractInfo(block: string): LogInfo {
  const info: LogInfo = {};

  // Quote: XXX SOL
  const q = block.match(/Quote:\s*([0-9,.]+)\s*SOL/);
  if (q) {
    const n = Number(String(q[1]).replace(/,/g, ''));
    if (Number.isFinite(n)) info.quoteSol = n;
  }

  // Risks lines
  const mint = block.match(/Mint Authority\s*→\s*([^\n]+)/);
  const freeze = block.match(/Freeze Authority\s*→\s*([^\n]+)/);
  const mut = block.match(/Mutable Metadata\s*→\s*([^\n]+)/);
  if (mint) info.mintAuthority = mint[1].trim();
  if (freeze) info.freezeAuthority = freeze[1].trim();
  if (mut) info.mutableMeta = mut[1].trim();

  // Top holders: lines contain (xx.xx%)
  const holders: number[] = [];
  for (const m of block.matchAll(/\((\d+(?:\.\d+)?)%\)/g)) {
    const v = Number(m[1]);
    if (Number.isFinite(v)) holders.push(v);
    if (holders.length >= 10) break;
  }
  if (holders.length) info.topHolders = holders;

  return info;
}

function median(nums: number[]): number {
  if (!nums.length) return NaN;
  const a = [...nums].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function pct(n: number, d: number): string {
  if (d <= 0) return '0.00%';
  return `${((n / d) * 100).toFixed(2)}%`;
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

function main() {
  const raw = JSON.parse(fs.readFileSync(JSON_FILE, 'utf-8')) as { generatedAt: string; rows: Row[] };
  const rows = raw.rows;

  const winners = rows
    .filter((r) => typeof r.multiple === 'number' && Number.isFinite(r.multiple) && (r.multiple as number) >= 5)
    .sort((a, b) => (b.multiple as number) - (a.multiple as number));

  const logText = fs.readFileSync(LOG_FILE, 'utf-8');
  const blocks = parseLogBlocks(logText);
  const byMint = new Map<string, LogInfo>();
  for (const b of blocks) {
    const mint = extractMint(b);
    if (!mint) continue;
    if (!byMint.has(mint)) byMint.set(mint, extractInfo(b));
  }

  // Aggregate initial conditions
  const quotes: number[] = [];
  const top1: number[] = [];
  const top3: number[] = [];
  let mintNo = 0,
    freezeNo = 0,
    mutableNo = 0,
    haveRisk = 0,
    haveHolders = 0,
    haveQuote = 0;

  for (const w of winners) {
    const inf = byMint.get(w.mint);
    if (!inf) continue;

    if (typeof inf.quoteSol === 'number' && Number.isFinite(inf.quoteSol)) {
      haveQuote += 1;
      quotes.push(inf.quoteSol);
    }

    if (inf.mintAuthority || inf.freezeAuthority || inf.mutableMeta) {
      haveRisk += 1;
      if ((inf.mintAuthority || '').toLowerCase().startsWith('no')) mintNo += 1;
      if ((inf.freezeAuthority || '').toLowerCase().startsWith('no')) freezeNo += 1;
      if ((inf.mutableMeta || '').toLowerCase().startsWith('no')) mutableNo += 1;
    }

    if (inf.topHolders && inf.topHolders.length) {
      haveHolders += 1;
      top1.push(inf.topHolders[0]);
      if (inf.topHolders.length >= 3) top3.push(inf.topHolders[0] + inf.topHolders[1] + inf.topHolders[2]);
    }
  }

  const md: string[] = [];
  md.push(`# Tokens >= 5x from pool open → ATH (first 200 pools)`);
  md.push('');
  md.push(`**Generated:** ${new Date().toISOString()}`);
  md.push("**Input rows:** `pools_js/time_to_ath_rows.json`");
  md.push("**Log:** `pools_js/logs/bot.out.log`");
  md.push('');

  md.push('## Filter result');
  md.push(`- **Count (>=5x):** ${winners.length} / ${rows.length} (${pct(winners.length, rows.length)})`);
  md.push('');

  md.push('## Nhận xét chung về thông tin ban đầu (nhóm >= 5x)');
  md.push('');
  md.push(`- **Initial liquidity (Quote SOL)**: n=${haveQuote} | median=${Number.isFinite(median(quotes)) ? median(quotes).toFixed(2) : 'N/A'} SOL | avg=${quotes.length ? (quotes.reduce((a,b)=>a+b,0)/quotes.length).toFixed(2) : 'N/A'} SOL`);
  md.push(`- **Holders concentration**: n=${haveHolders} | median Top1=${Number.isFinite(median(top1)) ? median(top1).toFixed(2) : 'N/A'}% | median Top3=${Number.isFinite(median(top3)) ? median(top3).toFixed(2) : 'N/A'}%`);
  md.push(`- **Risk flags (from log)**: n=${haveRisk}`);
  md.push(`  - Mint authority = No: ${mintNo}/${haveRisk} (${pct(mintNo, haveRisk)})`);
  md.push(`  - Freeze authority = No: ${freezeNo}/${haveRisk} (${pct(freezeNo, haveRisk)})`);
  md.push(`  - Mutable metadata = No: ${mutableNo}/${haveRisk} (${pct(mutableNo, haveRisk)})`);
  md.push('');
  md.push('**Gợi ý điều kiện tham khảo để mua new pool (từ nhóm >=5x):**');
  md.push('- Ưu tiên pool có **Quote liquidity không quá thấp** (tránh quá mỏng) nhưng cũng không cần quá lớn (nhiều pool >5x vẫn nằm vùng vài chục–vài trăm SOL).');
  md.push('- Tránh token có **Top1 holder quá cao** (rủi ro xả); nhóm >=5x vẫn có nhiều token top holder cao, nên dùng thêm rule: Top1 < 25–30% và Top3 < 50–60% (tuỳ khẩu vị).');
  md.push('- Bắt buộc các cờ rủi ro: **Mint Authority = No, Freeze Authority = No, Mutable Metadata = No** (tỉ lệ trong nhóm >=5x đang được thống kê ở trên).');
  md.push('- Ưu tiên DEX/pool có swap activity thật ngay sau mở pool (script dùng swap-derived price; nếu không có swap rõ ràng thì khó vào/ra).');
  md.push('');

  md.push('## Danh sách token >= 5x (top 30)');
  md.push('');
  md.push('| # | Source | Token | Mint | Pool | ATH x | Time-to-ATH | Quote SOL | Top1% | Top3% |');
  md.push('|---:|---|---|---|---|---:|---|---:|---:|---:|');

  const top = winners.slice(0, 30);
  for (let i = 0; i < top.length; i++) {
    const r = top[i];
    const inf = byMint.get(r.mint);
    const quote = typeof inf?.quoteSol === 'number' ? inf!.quoteSol!.toFixed(2) : '';
    const t1 = inf?.topHolders?.length ? inf.topHolders[0].toFixed(2) : '';
    const t3 = inf?.topHolders?.length && inf.topHolders.length >= 3 ? (inf.topHolders[0] + inf.topHolders[1] + inf.topHolders[2]).toFixed(2) : '';
    const dt = typeof r.dtMs === 'number' ? msToHuman(r.dtMs) : '';
    md.push(`| ${i + 1} | ${r.source} | ${r.name} (${r.symbol}) | ${r.mint} | ${r.poolAddress} | ${(r.multiple as number).toFixed(2)}x | ${dt} | ${quote} | ${t1} | ${t3} |`);
  }

  fs.writeFileSync(OUT_MD, md.join('\n'), 'utf-8');
  console.log('Wrote', OUT_MD);
}

main();
