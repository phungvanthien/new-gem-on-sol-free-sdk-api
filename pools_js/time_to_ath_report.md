# Time-to-ATH Report (first 200 pools)

**Generated:** 2026-01-21T08:09:39.926Z

## Data source
- **Pool discovery**: parsed from `pools_js/logs/bot.out.log` (lines containing `[Source:]`, `Time created`, token mint link, and `Pool Address`).
- **ATH (price + timestamp)**: computed from Helius enhanced transactions for `poolAddress` (swap-derived price from SOL/token transfers).
- **SOL/USD** (optional): CoinGecko current spot at report generation (127.38 USD).

## Summary
- **Pools found in log**: 200
- **Pools with ATH computed**: 188
- **Average time to ATH**: 19m 22s
- **Average ATH multiple (ATH / initial)**: 2539.87x
- **Median time to ATH**: 3m 23s
- **Median ATH multiple**: 1.01x
- **P90 (time)**: 1h 14m
- **P90 (multiple)**: 64.53x
- **P95 (time)**: 1h 25m
- **P95 (multiple)**: 192.04x

## Histogram (time from pool open → ATH)

```text
0-5m       | ██████████████████████████████ 103
5-15m      | ██████ 21
15-30m     | █████ 18
30-60m     | █████ 16
1-3h       | █████████ 30
3-6h       |  0
6-12h      |  0
12-24h     |  0
>24h       |  0
```

## ATH multiple distribution (Initial → ATH)

| Range (x) | Count | Percent | Avg time-to-ATH |
|---|---:|---:|---|
| ≤1x | 84 | 44.68% | 16m 43s |
| 1–2x | 56 | 29.79% | 25m 52s |
| 2–5x | 22 | 11.70% | 23m 0s |
| 5–10x | 0 | 0.00% | N/A |
| 10–20x | 3 | 1.60% | 1m 14s |
| 20–50x | 2 | 1.06% | 18m 21s |
| 50–100x | 7 | 3.72% | 10m 13s |
| 100–500x | 7 | 3.72% | 4m 36s |
| >500x | 7 | 3.72% | 19m 32s |

## Sample rows (first 50)

| # | Source | Token | Mint | Pool | Open (UTC) | Initial (UTC) | ATH (UTC) | Time-to-ATH | Initial (SOL) | ATH (SOL) | ATH x | Samples | Note |
|---:|---|---|---|---|---|---|---|---|---:|---:|---:|---:|---|
| 1 | Raydium AMM | Tyga's & Kylie's Dog (ROLLY) | `CgopRiZx6ap8nwSSiEFvA43WUXxrGkQn8efW6axJpump` | `CwV6xbrGy9McXFGL4GAnqHDjjo16xmnUhcM27bVt5h3s` | 2026-01-21T06:42:16.000Z | 2026-01-21T07:35:22.000Z | 2026-01-21T06:42:42.000Z | 26s | 0.000000057048 | 0.000000937134 | 16.43x | 24 |  |
| 2 | Meteora DAMM V2 | Summer.fi (SUMR) | `G6wtwHsaMwWhbZSvZF2KBdZyNidFivLRtMNa1xaTkTdM` | `G2S5RXy6iKAT6KoJEACeVHDf8AndkU7wWvXmxTT1Dx8F` | 2026-01-21T06:42:16.000Z | 2026-01-21T06:42:24.000Z | 2026-01-21T06:42:16.000Z | 0s | 0.000000895492 | 0.000000932116 | 1.04x | 2 |  |
| 3 | Raydium CLMM | Clippy (Clippy) | `9CthFKSutwBfYqKqYzaowSC7zogmudFggrzW3R7L8f7y` | `2c3peaYcLKQRifYa7jvuFTWFGmXhMZPoFF4XkJh78598` | 2026-01-21T06:42:16.000Z | 2026-01-21T06:42:16.000Z | 2026-01-21T06:42:16.000Z | 0s | 0.000010555250 | 0.000010555250 | 1.00x | 1 |  |
| 4 | PumpSwap | Fapcoin (Fapcoin) | `8vGr1eX9vfpootWiUPYa5kYoGx9bTuRy2Xc4dNMrpump` | `FdfbYAcEDTpr8MkqbNqQmZZS6Bwyq5f8UNpKXMwgWmYs` | 2026-01-21T06:42:16.000Z |  |  |  |  |  |  |  | No swap-derived prices from Helius txs (or not enough tx history) |
| 5 | Meteora DBC | PORNHUB OFFICIAL (PORNHUB) | `51DkJKCfsLSE4QFwdxGiN8QCbS6cDfRYyCLhruHKkyCP` | `8T5RYVzEWrAnsXYqXGCAzjKV7JBzHHcTHwRrZBRYTKS8` | 2026-01-21T06:42:17.000Z | 2026-01-21T06:49:49.000Z | 2026-01-21T06:49:49.000Z | 7m 32s | 0.000026035409 | 0.000026035409 | 1.00x | 5 |  |
| 6 | Meteora DAMM V2 | Genius_Terminal (Genius) | `GmJ2SdcUANkdESp7vP89wbVY8gjNkqF1S5MAV3fycpYK` | `4EkBMWi3aDQdQE1npQv638rZ96kqhyXtahqSRiWsjY5n` | 2026-01-21T06:42:17.000Z | 2026-01-21T08:09:33.000Z | 2026-01-21T07:50:27.000Z | 1h 8m | 0.000006077712 | 0.000013581144 | 2.23x | 446 |  |
| 7 | Meteora DBC | TimeKoin (TK) | `CYA59zPQdFHourZFUfEzg7xcgb37inabU7YPKRZK2RWL` | `FWaPCJDzvLrqPX5FjCmVrtKnsdtTWPqZWy3DHn3LH2rv` | 2026-01-21T06:42:18.000Z | 2026-01-21T06:49:43.000Z | 2026-01-21T06:42:18.000Z | 0s | 0.000019680550 | 0.000054664744 | 2.78x | 5 |  |
| 8 | Meteora DBC | RedBull Official Token (Red Bull) | `FG7cuy7amaSq2M52RcBv4QyCCoERjiiBesb3iTy1MKM6` | `2T5NqJMvoXARUYXn5zwNPdkvLAvoAj8zkdH2nGFeEjJS` | 2026-01-21T06:42:18.000Z | 2026-01-21T06:53:31.000Z | 2026-01-21T06:51:36.000Z | 9m 18s | 0.000012672453 | 0.000027049081 | 2.13x | 7 |  |
| 9 | PumpSwap | NEtwork MODULAR SUMMER_FI_COIN (sumr) | `B5cSPaf9qg4Kx2YvCtc6NpjfKVhNBxyMegZuV7ucBj9e` | `2fPCxpdcAqm51CpM5CaSqCzY8XWfSg9Y9RAsSwXWR7tY` | 2026-01-21T06:42:18.000Z | 2026-01-21T08:09:37.000Z | 2026-01-21T08:09:24.000Z | 1h 27m | 0.000002692547 | 0.000002704483 | 1.00x | 353 |  |
| 10 | PumpSwap | Terraformation (TERRA) | `9WjCqyq8xXtV8QdQYvoMdJYHaqdMpqhwdqUkYfYCZGY6` | `E2xzqt5CTNTmLXBvA1Fsr3B49esGMbcva5r5SybzjCiS` | 2026-01-21T06:42:18.000Z | 2026-01-21T06:59:55.000Z | 2026-01-21T06:59:38.000Z | 17m 20s | 0.000000564000 | 0.000000623811 | 1.11x | 29 |  |
| 11 | Raydium CLMM | Smart money (聪明钱) | `AKj98aGcpZTpoF8FUMcu6TiYxPaobN4wQoaMTQeZJCrb` | `HPhFS2PUmvJQ61yAefVw5AbVQ2TASvUKkDgVkVy2LZ8` | 2026-01-21T06:42:18.000Z | 2026-01-21T07:16:17.000Z | 2026-01-21T07:15:45.000Z | 33m 27s | 0.000001288449 | 0.000001307855 | 1.02x | 13 |  |
| 12 | Raydium CLMM | Blinkz (Blinkz) | `DGVQzThiuDubjPvxFqvLsQ57sGQ8e3urZcNhdrG1RD8L` | `9FXNSPrNHNVHwFGysKtyxmcq1TV6RULanPaqs3W98Ae8` | 2026-01-21T06:42:18.000Z | 2026-01-21T07:25:36.000Z | 2026-01-21T07:24:52.000Z | 42m 34s | 0.000000863382 | 0.000000864257 | 1.00x | 63 |  |
| 13 | PumpSwap | AIRBNB (AIRBNB) | `3qokVVtqNoLzxw7dMjjhVhMeCTKhqBwB3ZhvqZU53sGH` | `8oY8AWZSDxPqXujdNsLQ54RdLMCXqRmKv8LteMMyzJax` | 2026-01-21T06:42:19.000Z | 2026-01-21T06:43:40.000Z | 2026-01-21T06:43:00.000Z | 41s | 0.000000008571 | 0.000000166632 | 19.44x | 3 |  |
| 14 | PumpSwap | IMMUNE_FI_COIN GRAVITY Sol (imu) | `53xGfDQYjn2RHFmSihoR3CZ14b7DM1qQwYLRbcWhmzhN` | `3KjjosmECzyixDahw59YhM9ZjeqMdWcpTbkFFSwox5aq` | 2026-01-21T06:42:19.000Z | 2026-01-21T08:10:41.000Z | 2026-01-21T08:02:07.000Z | 1h 19m | 0.000002556490 | 0.000002574802 | 1.01x | 303 |  |
| 15 | Meteora DBC | 402test (402test) | `CCskk41M99yXKJ249eWZmZFNLcbDDyHCrjvLSjZzhfvs` | `hKSeevB1QwC274zk85LE9oq2jLfEzh4jJ4vtAqeHtu5` | 2026-01-21T06:42:19.000Z | 2026-01-21T06:46:47.000Z | 2026-01-21T06:42:19.000Z | 0s | 0.000023680551 | 0.000024717673 | 1.04x | 5 |  |
| 16 | Meteora DAMM V2 | Quote: 120.757696705 SOL ($NaN) | `AerNQMcUqbo9CKJg1JxLrupz7jQXDbKFpgRG4mYnrSo9` | `HP7otCVjHR3Sxgpa9gpVggWNXieyf7j2FpeCZrieij37` | 2026-01-21T06:42:20.000Z | 2026-01-21T06:46:58.000Z | 2026-01-21T06:42:20.000Z | 0s | 0.014813618196 | 0.058387535173 | 3.94x | 2 |  |
| 17 | Meteora DAMM V2 | Capybobo (Capybobo) | `2oMsBJg33akgk2kqtfqoT6eSMBDDVGvVoEyS1wELF86h` | `CmkLn2ntt8MDYmU5yscnGetv8NZwiwb5YDb6utGi1UX4` | 2026-01-21T06:42:20.000Z | 2026-01-21T07:47:48.000Z | 2026-01-21T07:47:26.000Z | 1h 5m | 0.000006025664 | 0.000010763430 | 1.79x | 3 |  |
| 18 | Meteora DLMM | the memes will continue (Memes) | `5dxdLpp7epQ9hEY14KUtYa8Bj4kb1ebiovyyUyDkbonk` | `E7VDuw74U4rR5vb5S6Hnv46vPMnyH6Mqp8GWR9F8uvJ5` | 2026-01-21T06:42:21.000Z | 2026-01-21T08:07:47.000Z | 2026-01-21T07:15:31.000Z | 33m 10s | 0.000012311721 | 1.236039806996 | 100395.37x | 17 |  |
| 19 | Meteora DAMM V2 | FIFA World Cup 2026 (WorldCup) | `J5AhZ138bYeuoYoX9JkMyijHVomfmQJQQs4VDdZoMcVr` | `FvRRd6Kf9t7f6foLxsMtAkTsX1fPxcJXu1xVEvM8M4c7` | 2026-01-21T06:42:21.000Z | 2026-01-21T07:56:39.000Z | 2026-01-21T07:56:39.000Z | 1h 14m | 0.000001989036 | 0.000001989036 | 1.00x | 2 |  |
| 20 | PumpSwap | Scanning Curt Cignetti (SCANNING) | `3Xvb3bsjsPsyExy9Nw5y65R6d1tKaWe4poX4rCRGBs8B` | `GAqSrfdcwwBAf8NGAYPzdRDwv4SWTtxqYhe145aNZiC5` | 2026-01-21T06:42:21.000Z | 2026-01-21T06:42:21.000Z | 2026-01-21T06:42:21.000Z | 0s | 0.000001195217 | 0.000001195217 | 1.00x | 1 |  |
| 21 | Meteora DAMM V2 | Avici (Avici) | `5u3a1qVy6HAV81XoKH6FDNK2TBGhfTZdVWXpVRqEJPFc` | `rPpjB6wPfc73vuzF1BHGc96zweczXgtxvFFeAchYYdQ` | 2026-01-21T06:42:22.000Z | 2026-01-21T06:42:51.000Z | 2026-01-21T06:42:22.000Z | 0s | 0.000001014913 | 0.000001020469 | 1.01x | 2 |  |
| 22 | Raydium CLMM | BFS  search (BFS) | `GANtK9a5rz7nzteaTG1xcmRxzczkBg4RaJApjjyUpMjG` | `AKbqh8eKx4kfAYLDT2VkDMegscHGwxxnwEQeVMfEiWPT` | 2026-01-21T06:42:23.000Z | 2026-01-21T06:52:37.000Z | 2026-01-21T06:52:37.000Z | 10m 14s | 0.000000585952 | 0.000000585952 | 1.00x | 13 |  |
| 23 | Raydium CLMM | Immunefi (IMU) | `CtLd2Yndb2nyYBN6n3vT3YYKieUEt2AqxLAoxNe7Ko5M` | `3sfgPKxLgKjUXkhQKHUci3B97XVN5bcaQt46kyG4UmsJ` | 2026-01-21T06:42:23.000Z | 2026-01-21T06:42:23.000Z | 2026-01-21T06:42:23.000Z | 0s | 0.000001903406 | 0.000001903406 | 1.00x | 1 |  |
| 24 | Meteora DAMM V2 | 我踏马上涨了🔥🔥 ($马上涨) | `DK8V18CJtXPFHobBA9sGBJFjdTEf6jaybxYp6rp1Pi89` | `8EJxyvQVTxH8D6HkAN2tZDN516BasZTMnVwVoaEZaxur` | 2026-01-21T06:42:23.000Z | 2026-01-21T06:43:41.000Z | 2026-01-21T06:43:10.000Z | 47s | 0.000002134809 | 0.000002357088 | 1.10x | 3 |  |
| 25 | Raydium CPMM | LYNK (LYNK) | `HZG1RVn4zcRM7zEFEVGYPGoPzPAWAj2AAdvQivfmLYNK` | `8zVgKWbJDtvq3MQ4gqBPQPWNRRmbrSUn1dsiK26ny3Wf` | 2026-01-21T06:42:22.000Z | 2026-01-21T08:00:02.000Z | 2026-01-21T08:00:02.000Z | 1h 17m | 0.000020073567 | 0.000020073567 | 1.00x | 2 |  |
| 26 | Meteora AMM | Quote: 46.31k SOL ($NaN) | `mjKvZGSovVH1UCdQTnsyEMrcrDtnhTvSDpyr4fCwhZy` | `EAcZ6m6MsHqEHqwnk67AMCmDWWnVbbvWySD67yP7H1vF` | 2026-01-21T06:42:24.000Z |  |  |  |  |  |  |  | No swap-derived prices from Helius txs (or not enough tx history) |
| 27 | Meteora DAMM V2 | PsyopTrump (PsyopTrump) | `jaoJPkTRxKUYL4UmABSgpddbTxUGDKCwugQTNRHwBZD` | `255SLbr9iLYNw9ZCQhcKAyMv3SLrRuDgwsak5H3242nu` | 2026-01-21T06:42:24.000Z | 2026-01-21T06:42:57.000Z | 2026-01-21T06:42:24.000Z | 0s | 0.000000125404 | 0.000009173550 | 73.15x | 2 |  |
| 28 | PumpSwap | Rush BRIDge ETHGAS_MARKETS_COIN (gwei) | `9j6VR2aKPr5peptCtFyS7H2dmN2YXfTpmhx4XXwNsvnQ` | `C7tqCtVurDakyksQF2tUq4EbTLiCrt9WffR4sEaT78cT` | 2026-01-21T06:42:24.000Z | 2026-01-21T08:12:00.000Z | 2026-01-21T08:11:22.000Z | 1h 28m | 0.000002467065 | 0.000002475309 | 1.00x | 357 |  |
| 29 | Meteora DAMM V2 | 17 YEAR OLD BIOTECH (CLINIVUE) | `8yeHNCd1zxeZ6tJgEL8bJ4ug9c76J5Bt5W8ThSjYypAH` | `XmKTrxuFHxh3hCDW5jrAtSPrFmxw2HYgUTFqcLAJJHx` | 2026-01-21T06:42:24.000Z | 2026-01-21T06:44:12.000Z | 2026-01-21T06:44:12.000Z | 1m 48s | 0.000020396851 | 0.000020396851 | 1.00x | 2 |  |
| 30 | PumpSwap | FUND (FUND) | `F3mfxz8nnLm3EYcMs3bf5FRmxrq9pfWVipSkkue14dHj` | `BjW5MDAmjvciZRPGr2GzwATeb4Z8Fwxyiho1VGTXguuL` | 2026-01-21T06:42:25.000Z | 2026-01-21T07:05:45.000Z | 2026-01-21T06:57:44.000Z | 15m 19s | 0.000000167188 | 0.000000504452 | 3.02x | 27 |  |
| 31 | Meteora DAMM V2 | U.S Oil (USOR) | `9DKAbKFbzGwLScstjweJQqjaxjH7ZTbDfrBvH3RdQxWW` | `FxYNk4nrzhqSzpRXM1R8BVkE5inpidrNQBrd6yUZsTjM` | 2026-01-21T06:42:26.000Z | 2026-01-21T07:34:08.000Z | 2026-01-21T07:33:38.000Z | 51m 12s | 0.000001147432 | 0.000001162505 | 1.01x | 286 |  |
| 32 | Meteora DAMM V2 | ELON COIN (ELN) | `8GLx8S8XQfuzSTn6tjT6fDWNcY517CzBxLvL768eWm8w` | `7MJv6doccefBu7Msjfh16iMzRUpPdHHKQ5Xuw56YqqBw` | 2026-01-21T06:42:26.000Z | 2026-01-21T07:06:04.000Z | 2026-01-21T07:00:42.000Z | 18m 16s | 0.000000409143 | 0.000000895031 | 2.19x | 154 |  |
| 33 | Meteora DAMM V2 | Quote: 249.872749191 SOL ($32,056.17) | `GTvsnToBPXKbbhKCZER8geAsqHS9WSSEswQpAfJyXBwB` | `EyY2bSEQe4ckvxb4SUvmDu1HLbvkytP4fraHAzqM5W9Y` | 2026-01-21T06:42:31.000Z | 2026-01-21T06:58:39.000Z | 2026-01-21T06:42:31.000Z | 0s | 0.000249715913 | 0.012530334471 | 50.18x | 6 |  |
| 34 | Raydium CLMM | The 51st State Of America (Greenland) | `7sss7GmjFGaDsasYzFrbzQrXBmrpGDD3E4jn7RWyFizM` | `2AV2exCWjwffhjHcGvcVKgJVn9U7E2i4qPjLCdXZAuFY` | 2026-01-21T06:42:31.000Z | 2026-01-21T06:42:31.000Z | 2026-01-21T06:42:31.000Z | 0s | 0.000000017034 | 0.000000017034 | 1.00x | 1 |  |
| 35 | Meteora DAMM V2 | Quote: 190.894891905 SOL ($24,489.91) | `8tE7KXEoi5r45UmNCabcVe7hKSxshXr5h8uNgK9pVaDj` | `AJPfCZKrgrEZdeEM6ECbZww3YcACF8vZiByFdGbYdCFx` | 2026-01-21T06:42:31.000Z | 2026-01-21T06:42:31.000Z | 2026-01-21T06:42:31.000Z | 0s | 0.007283830002 | 0.007283830002 | 1.00x | 1 |  |
| 36 | Meteora DAMM V2 | Quote: 66.295994161 SOL ($8,505.11) | `Dvn8Fc2k1Bkh6PJ6jN6h2cjTTUkoFLtpVGyWn6MgZaFE` | `3S2CebCV2Pih6VHUagYqyxoxfJFTFDxLDW3QGi1oRS5c` | 2026-01-21T06:42:33.000Z | 2026-01-21T06:42:33.000Z | 2026-01-21T06:42:33.000Z | 0s | 0.000866884983 | 0.000866884983 | 1.00x | 1 |  |
| 37 | Meteora DAMM V2 | MetaMask (MetaMask) | `d58f6wZkJWHxkgrKdi8QMKpJ5yp6zpkAdRFPD7CZLFf` | `67x7Ub85fVDA9hb3xSbYzEicor4P2EXR1s8fmsMsYFtB` | 2026-01-21T06:42:35.000Z | 2026-01-21T07:29:10.000Z | 2026-01-21T07:05:32.000Z | 22m 57s | 0.000024098913 | 0.000043839042 | 1.82x | 54 |  |
| 38 | Meteora DBC | Google (Google) | `CBKLBiozsGGu5o33X1LAg95sg4bQ18DDhep3vJAKrfdQ` | `DwmEwCCu4nMdNAMqN5682F2LEzcb7v2995rfShJTtxzb` | 2026-01-21T06:42:36.000Z | 2026-01-21T07:00:11.000Z | 2026-01-21T06:45:37.000Z | 3m 1s | 0.000017658554 | 0.000023606359 | 1.34x | 16 |  |
| 39 | PumpSwap | TimeKoin (TK) | `13NjB9axQjWHFixtRBQeeXmBKsSUGq6QQa2FcTMzyKwc` | `Edhn4VkLuzePpuQm7FP3cLE9GNzMTzgCtqFUA4Fj81pW` | 2026-01-21T06:43:49.000Z | 2026-01-21T06:43:51.000Z | 2026-01-21T06:43:51.000Z | 2s | 0.000000111533 | 0.000000111533 | 1.00x | 2 |  |
| 40 | PumpSwap | OPTIMISTIc SENT_RWA_COINS EDGe (SENT) | `9B9H8CfRhotvMvhcgq9jrywvFTHTwFFoFZR2poF6D5bW` | `5A7LvreZUwx5nCsLmLUNScEd8CumUCMF4puUkroJni9N` | 2026-01-21T06:43:49.000Z | 2026-01-21T06:43:49.000Z | 2026-01-21T06:43:49.000Z | 0s | 0.000006696379 | 0.000006696379 | 1.00x | 1 |  |
| 41 | PumpSwap | Edge BLock TRUMP AIR (TRUMPAIR) | `DY3818npi2xheSh7M832MJodjQJCtLioBXJUeWVoJNDp` | `HHahTUERpCFhyTPcCRN9tbncZKhGuG3JVzxuFzDWww5q` | 2026-01-21T06:43:49.000Z | 2026-01-21T08:06:29.000Z | 2026-01-21T08:03:17.000Z | 1h 19m | 0.000003743476 | 0.000013937937 | 3.72x | 3 |  |
| 42 | Raydium CLMM | USOR-KXT (USOR) | `Gg28a9k8m4rjvJtrrqvLL6bSMHz9PCSWZypnvBYFMpPp` | `2PHSMmNWBZ63xDjwXr8D82uZPfNYVKvxQk7sou5WPX9t` | 2026-01-21T06:43:49.000Z | 2026-01-21T08:12:57.000Z | 2026-01-21T08:12:57.000Z | 1h 29m | 0.000002049578 | 0.000002049578 | 1.00x | 52 |  |
| 43 | Meteora DAMM V2 | Numeko Coin (NUME) | `6wwn4MjxkorG7TBt6YZKJ8N5dSuvUNrKeKhZpyY9t7yD` | `6FxbPuUgCx6TSoVbETc6fNmYtC3JgQE12PFknvAZWHA4` | 2026-01-21T06:43:50.000Z | 2026-01-21T06:43:50.000Z | 2026-01-21T06:43:50.000Z | 0s | 0.000009216212 | 0.000009216212 | 1.00x | 1 |  |
| 44 | Meteora DAMM V2 | Federal Reserve (FED) | `Bf19Dh1LvBxkpttBUMNuAzFAoC6zhG2P52KNMgEDCFpv` | `5Rsw4cqACcG1atLSh9iMjhe7YSbFF6CF3uHFkLZf8bHw` | 2026-01-21T06:43:51.000Z | 2026-01-21T07:04:29.000Z | 2026-01-21T07:04:29.000Z | 20m 38s | 0.000020716188 | 0.000020716188 | 1.00x | 5 |  |
| 45 | Meteora DAMM V2 | GREENLAND (GREENLAND) | `79d4dbeWgDCEc8BWz3zzj7fSFdjt8reUYtTgtFpcCska` | `J8qsh6aqu5B9oV165VDnhiUuWNMkGPNwx6zY1btiBXGr` | 2026-01-21T06:43:52.000Z | 2026-01-21T06:48:23.000Z | 2026-01-21T06:43:52.000Z | 0s | 0.000000025432 | 0.001441669086 | 56687.25x | 2 |  |
| 46 | Meteora DAMM V2 | PorkDepin-Token-s (PORK) | `5dvokfLokhL1L5q61MRM3NrfECv6epMLHtKEgcMde52b` | `HQ1ZWqj31PQ3q4YRAYrbCyE4DjVKVpV3DZTHa3zxH3oL` | 2026-01-21T06:43:52.000Z | 2026-01-21T07:01:50.000Z | 2026-01-21T07:01:46.000Z | 17m 54s | 0.000002889434 | 0.000002896105 | 1.00x | 30 |  |
| 47 | Raydium CPMM | Seeker (SKR) | `E5fEzqw24NxPWd3W8rSkPnsUqxpRVnb8om9EyDEJSsKr` | `B9dEcesQcBGByYgDqSa2Nmq6rEYhJ4LqdKBAG2j3iNFk` | 2026-01-21T06:43:52.000Z | 2026-01-21T06:44:22.000Z | 2026-01-21T06:43:52.000Z | 0s | 0.000076957387 | 0.000077127673 | 1.00x | 2 |  |
| 48 | PumpSwap | INFINEX_COIN SURge LAYER2 (INX) | `4GMT7wucnmwUUqkTJf2JJpop7EyLZ3uUDzfb4yLFhTcB` | `CaQwkomh5FgmzRW28wQsZ6YPMoK938v4v8CFWJ4vLgYn` | 2026-01-21T06:43:53.000Z | 2026-01-21T08:13:35.000Z | 2026-01-21T08:06:27.000Z | 1h 22m | 0.000003342769 | 0.000003399284 | 1.02x | 357 |  |
| 49 | Meteora DAMM V2 | Seeker | Solana Mobile (SKR) | `5iuViWtk2u1rha3b2KTs3M1B5LUTUfaFU8QYg9kJ1Z8T` | `zuppWiR6yBRBm7gRobgCF1hcTs7iJQBpthCUwA8bgKr` | 2026-01-21T06:43:54.000Z | 2026-01-21T07:25:53.000Z | 2026-01-21T07:25:48.000Z | 41m 54s | 0.000000917196 | 0.000000928829 | 1.01x | 217 |  |
| 50 | PumpSwap | The First Frog (FROG) | `H4oBV4shybhCbv536Z2Gk9UD6gsVZXVyPGP9taEJrAEg` | `B9gHM2GtzYswitypKvWiijzxAqz2zf7yYUUcxxavLBuX` | 2026-01-21T06:43:55.000Z | 2026-01-21T06:51:31.000Z | 2026-01-21T06:47:39.000Z | 3m 44s | 0.000000372633 | 0.000000535363 | 1.44x | 7 |  |

## Reproducibility
- Script: `pools_js/report_time_to_ath.ts`
- Log file: `/Users/phungvanthien/Desktop/Newpools/new-pool-solana/pools_js/logs/bot.out.log`
- Output: `/Users/phungvanthien/Desktop/Newpools/new-pool-solana/pools_js/time_to_ath_report.md`