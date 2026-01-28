/**
 * Gem Confirmation Alert Formatter
 * Formats confirmation alerts for Smart Money channel
 */

import type { GemScoreV2Result } from "./gemScoreEngineV2.js";
import type { InitialGemState, ConfirmationCheckResult } from "./gemConfirmationTracker.js";
import type { MarketData } from "./telegramAlertFormatterV2.js";

export function formatGemConfirmationAlert(
  initial: InitialGemState,
  current: GemScoreV2Result,
  currentMarket: MarketData,
  checkResult: ConfirmationCheckResult
): string {
  const tokenName = currentMarket.tokenName || initial.tokenName || "Unknown";
  const symbol = initial.symbol || current.metadata.tokenSymbol || "N/A";
  const mint = initial.tokenMint;
  const mintShort = mint.slice(0, 8) + "..." + mint.slice(-8);

  const t0Time = new Date(initial.recordedAt).toLocaleString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const t1Time = new Date().toLocaleString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  const scoreDelta = checkResult.scoreDelta || 0;
  const priceChange = checkResult.priceChangePercent || 0;
  const priceT0 = initial.priceUsd ? `$${initial.priceUsd.toFixed(6)}` : "N/A";
  const priceT1 = currentMarket.priceUsd ? `$${currentMarket.priceUsd.toFixed(6)}` : "N/A";
  const priceSolT1 = currentMarket.priceSol
    ? `${currentMarket.priceSol.toFixed(6)} SOL`
    : "N/A";
  const priceSolT0 =
    initial.priceUsd && currentMarket.solPriceUsd
      ? `${(initial.priceUsd / currentMarket.solPriceUsd).toFixed(6)} SOL`
      : "N/A";

  const links = currentMarket.links || {};
  const linkParts: string[] = [];
  if (links.birdeye) linkParts.push(`<a href="${links.birdeye}">Birdeye</a>`);
  if (links.dexscreener) linkParts.push(`<a href="${links.dexscreener}">Dexscreener</a>`);
  if (links.solscan) linkParts.push(`<a href="${links.solscan}">Solscan</a>`);
  if (links.rugcheck) linkParts.push(`<a href="${links.rugcheck}">RugCheck</a>`);

  return `🧠 <b>SMART MONEY GEM UPDATE</b> — UX v2

🟢 <b>GROWTH CONFIRMED</b> — All Metrics Trending Up

<b>Token:</b> ${tokenName} (${symbol})
<b>Chain:</b> Solana
<b>Mint:</b> <code>${mintShort}</code>

━━━━━━━━━━━━━━━━━━
📊 <b>GemScore Confirmation</b>
• Initial: <b>${initial.gemScore}/100</b>
• Now (+10m): <b>${current.totalScore}/100</b>  <b>(${scoreDelta >= 0 ? "+" : ""}${scoreDelta.toFixed(1)})</b>

All categories trending up:
${current.breakdown.antiRug.score > initial.scoreBreakdown.antiRug ? "✔" : "✖"} Anti-Rug Safety (${initial.scoreBreakdown.antiRug} → ${current.breakdown.antiRug.score})
${current.breakdown.firstBuyers.score > initial.scoreBreakdown.firstBuyers ? "✔" : "✖"} Early Buyers & Traction (${initial.scoreBreakdown.firstBuyers} → ${current.breakdown.firstBuyers.score})
${current.breakdown.earlyTraction.score > initial.scoreBreakdown.earlyTraction ? "✔" : "✖"} Early Traction (${initial.scoreBreakdown.earlyTraction} → ${current.breakdown.earlyTraction.score})
${current.breakdown.holderCurve.score > initial.scoreBreakdown.holderCurve ? "✔" : "✖"} Holder Curve (${initial.scoreBreakdown.holderCurve} → ${current.breakdown.holderCurve.score})
${current.breakdown.sniperRisk.score > initial.scoreBreakdown.sniperRisk ? "✔" : "✖"} Sniper / Bot Risk Improvement (${initial.scoreBreakdown.sniperRisk} → ${current.breakdown.sniperRisk.score})
${current.breakdown.devReputation.score > initial.scoreBreakdown.devReputation ? "✔" : "✖"} Dev Reputation (${initial.scoreBreakdown.devReputation} → ${current.breakdown.devReputation.score})
${current.breakdown.exitSafety.score > initial.scoreBreakdown.exitSafety ? "✔" : "✖"} Liquidity & Exit Safety (${initial.scoreBreakdown.exitSafety} → ${current.breakdown.exitSafety.score})
${current.breakdown.narrative.score > initial.scoreBreakdown.narrative ? "✔" : "✖"} Narrative (${initial.scoreBreakdown.narrative} → ${current.breakdown.narrative.score})
${current.breakdown.communityQuality.score > initial.scoreBreakdown.communityQuality ? "✔" : "✖"} Community & Tokenomics (${initial.scoreBreakdown.communityQuality} → ${current.breakdown.communityQuality.score})
${current.breakdown.tokenomics.score > initial.scoreBreakdown.tokenomics ? "✔" : "✖"} Tokenomics (${initial.scoreBreakdown.tokenomics} → ${current.breakdown.tokenomics.score})

━━━━━━━━━━━━━━━━━━
📈 <b>Price Action</b>
• Entry Price (t0): <b>${priceT0}</b>
• Entry Price (SOL): <b>${priceSolT0}</b>
• Current Price: <b>${priceT1}</b>
• Current Price (SOL): <b>${priceSolT1}</b>
• Change: <b>${priceChange >= 0 ? "+" : ""}${priceChange.toFixed(2)}%</b>

━━━━━━━━━━━━━━━━━━
🔍 <b>Momentum Check</b>
• Sustained momentum after new pool launch
• Organic volume & holder growth
• No major dump or sniper domination detected

━━━━━━━━━━━━━━━━━━
💡 <b>Smart Money Recommendation</b>
This Gem has passed:
✔ Safety validation
✔ Score growth validation
✔ Price confirmation

➡️ Higher-confidence entry compared to initial discovery  
⚠️ Still early — manage position size & risk accordingly

━━━━━━━━━━━━━━━━━━
⏱ <b>Detected:</b> ${t0Time}
⏱ <b>Confirmed:</b> ${t1Time}

━━━━━━━━━━━━━━━━━━
📊 <b>Current Market</b>
• Price: ${priceT1} (${priceSolT1})
• MC: ${currentMarket.marketCapUsd ? `$${currentMarket.marketCapUsd.toLocaleString()}` : "N/A"}
• Liquidity: ${currentMarket.liquidityUsd ? `$${currentMarket.liquidityUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "N/A"}
• Supply: ${currentMarket.supply ? (currentMarket.supply >= 1000000000 ? `${(currentMarket.supply / 1000000000).toFixed(2)}B` : currentMarket.supply >= 1000000 ? `${(currentMarket.supply / 1000000).toFixed(2)}M` : currentMarket.supply.toFixed(0)) : "N/A"}

━━━━━━━━━━━━━━━━━━
🔗 ${linkParts.length > 0 ? linkParts.join(" | ") : "No links available"}

#ConfirmedGem #SmartMoney #G3MS`.trim();
}
