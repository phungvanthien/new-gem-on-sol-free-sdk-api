# Solana New Pools

Groundbreaking Solana Liquidity Pool Watcher script, your ultimate companion for staying ahead in the decentralized finance (DeFi) landscape! Seamlessly integrated into the Solana blockchain ecosystem, this script tirelessly monitors the creation of new liquidity pools in real-time, ensuring you never miss a beat in the vibrant world of DeFi opportunities.

![Working Demo](image.png)
## Running App

1. Fork `https://github.com/debugtitan/new-pool-solana.git` repository into your own namespace such as `yourusername/new-pool-solana`.

2. Clone your project locally:

```bash
git clone https://github.com/debugtitan/new-pool-solana.git 
cd new-pool-solana
```

- Run JavaScript App (recommended)
    - move to JavaScript dir
        -  ``` 
            cd pools_js 
            ```
    - install dependencies
        - ` npm i `
    - create `.env` (see `pools_js/env.example`) and set:
        - `BOT_TOKEN`
        - `CHANNEL_ID`
        - `RPC_CONNECTION` (optional)
    - start app locally
        - ` npm run dev `

### Available DEX watchers

The JS watcher lets you choose which Solana DEX programs to monitor by setting `ENABLE_DEXES` in `pools_js/.env`. The `all-dex.env` file already demonstrates the full set of supported DEXes. Some of the built-in identifiers include:

```
raydium, raydium_amm, raydium_clmm, raydium_cpmm, raydium_launchpad,
orca, meteora_amm, meteora_dlmm, meteora_damm_v2, meteora_dbc,
pumpfun, pumpswap, moonshot, heaven, sugar, boop_fun
```

Use a comma-separated list to enable multiple watchers (e.g., `ENABLE_DEXES=raydium,orca,meteora_amm`). If you run against the public `api.mainnet-beta.solana.com`, keep the list short to avoid 429s. With a private RPC/WSS you can enable the full list from `all-dex.env` for the most coverage.

### Optional: use Helius RPC/WSS

If you want Helius’ infrastructure, update `pools_js/.env` (or `all-dex.env`) with:

```
RPC_CONNECTION=https://rpc.helius.xyz/?api-key=7a3c5028-0546-4146-8bf1-f9aeaddb3306
WSS_CONNECTION=wss://ws.helius.xyz/?api-key=7a3c5028-0546-4146-8bf1-f9aeaddb3306
```

Replace the key with your private Helius API key before committing. With this RPC you can safely enable more DEXes (set `USE_POLLING=1` if you still see 429s).

### MVP vs Full mode + scoring delay

- `MODE` controls how aggressive the watcher runs:
  - `FULL`: enables the configured `ENABLE_DEXES`, `RPC_RPS`, etc. (default).
  - `MVP`: forces `MVP_ENABLE_DEXES`, `MVP_RPC_RPS`, and `MVP_USE_POLLING` to keep RPS low and poll Raydium only.
- Add `MIN_POOL_AGE_SEC` if you want the watcher to wait a few seconds before scoring a pool so holders/stats settle.
- `SCORING_SOFTEN_FACTOR` (0–1) nudges up the Gem Score before the UX V2 alert is sent, helping new pools pass the threshold while still showing the full breakdown.

Set these alongside the other env values to toggle the behavior you need for MVP or Full mode.

### MVP scoring tweaks

- `FIRST_BUYERS_MIN_SCORE`, `COMMUNITY_MIN_SCORE`, `TOKENOMICS_MIN_SCORE` (defaults 1) guarantee those modules contribute a base point even while data is loading.  
- `SCORING_SOFTEN_FACTOR` and `DEV_REPUTATION_MIN_SCORE` -- already on the alert pipeline -- continue to nudge totals toward 100 while keeping the breakdown informative.  

### Soften scoring + scoring delay

- `MIN_POOL_AGE_SEC` controls how long the bot waits before scoring a pool; raising it lets on-chain metrics “catch up” (currently set to `45s`).
- `SCORING_SOFTEN_FACTOR` adds points (0–1 range); e.g. `0.15` gives +15 score to help early gems pass thresholds.
- `DEV_REPUTATION_MIN_SCORE` (default `2`) guarantees the Dev Reputation module never drops below that value when data is sparse.

### Alert UX V2

Set `USE_UX_ALERT_FORMAT_V2=1` (and `USE_UX_ALERT_FORMAT=0`) in `pools_js/.env` to enable the UX-Optimized Telegram template described in `pools_js/PROJECT_REPORT_EN.md`. This adds Archetype, Sniper Window, Expected Outcome, Exit Signals, and other context that the “UX V2” workflow expects.

- Run Python App
    - redirect to Python dir
        - ```
          cd pools_py
          ```
    - create your virtual environment
    - launch your virtual environment
    - install packages
        - ```
          pip install -r requirements.txt
          ```
    - start app
        - ` python app.py `


# Tasks
- [x] codebase setup
- [x] cross language integration
- [x] web3 implementation
- [x] event listener 
- [x] telegram bot integration
- [x] app testing

    
    
