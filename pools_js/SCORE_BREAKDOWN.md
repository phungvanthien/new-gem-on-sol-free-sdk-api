# Early Gem Score Guide

This guide explains how the modules that reliably contribute points for newly detected pools add up to the 100-point GemScore that the bot surfaces in alerts. Modules that often stall at 0 because their APIs are still indexing (e.g., First Buyers, Dev Reputation) are omitted from this breakdown until sufficient data arrives.

| Module | Max Points | Rationale for early gems |
| ------ | ---------- | ------------------------ |
| **Anti-Rug** | 25 | Layers of authority checks, RugCheck risk levels, liquidity status, and holder concentration make this module the widest net for safety. Early pools get partial credit as soon as RugCheck returns (after `RUGCHECK_DELAY_MS`), and hard `DANGER` flags short-circuit additional points. |
| **Early Traction** | 25 | Rewards upward momentum in volume, liquidity, and price sourced from DexScreener and Birdeye. Cached lookups (`DEXSCREENER_CACHE_MS`, `BIRDEYE_CACHE_MS`) plus the rolling `FIRST_BUYERS_EARLY_WINDOW_MS` ensure we capture spikes quickly. |
| **Holder Curve** | 15 | Measures holders-per-hour using RPC and Solscan snapshots. During the first minutes (`HOLDER_CURVE_MIN_AGE_SEC`), an early score controlled by `HOLDER_CURVE_EARLY_SCORE_BASE` + per-holder bonuses keeps the module >0 while still plotting the shape. Once growth thresholds (`HOLDER_CURVE_LOW/MID/HIGH_THRESHOLD`) are crossed, the remaining weight (up to 10 points) is awarded. |
| **Sniper Risk** | 10 | Detects bot timing, wallet homogeneity, and suspicious pattern ratios. Even minimal early trades quickly flag sniper intensity and fill this module. |
| **Exit Safety** | 10 | Banks on LP burn/lock status, mint/freeze authority revocations, and RugCheck liquidity flags. Early data is often available, so this module contributes immediately toward the total. |
| **Narrative** | 10 | Synthesizes metadata, DexScreener mentions, and developer narratives; it is the home for qualitative signals and hypotheses that can be inferred as soon as the token metadata is readable. |
| **Community** | 5 | Monitors Telegram groups/channels via GramJS. Public engagement can surface even before other signals settle, so this module has a modest allocation that still lets active communities boost the score. |

Total = 100 points. Early scoring paths (e.g., Holder Curve bonus points, Sniper Risk heuristics) ensure the GemScore remains informative even when slower APIs are still populating their data. Whenever a module shows `EARLY` status or lack of data, consult the logs for the specific API fetch result before drawing conclusions.
