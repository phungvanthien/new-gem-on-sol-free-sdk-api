# Tokens >= 5x from pool open → ATH (first 200 pools)

**Generated:** 2026-01-21T08:28:16.457Z
**Input rows:** `pools_js/time_to_ath_rows.json`
**Log:** `pools_js/logs/bot.out.log`

## Filter result
- **Count (>=5x):** 26 / 200 (13.00%)

## Nhận xét chung về thông tin ban đầu (nhóm >= 5x)

- **Initial liquidity (Quote SOL)**: n=26 | median=118.89 SOL | avg=156.79 SOL
- **Holders concentration**: n=26 | median Top1=17.52% | median Top3=24.19%
- **Risk flags (from log)**: n=26
  - Mint authority = No: 25/26 (96.15%)
  - Freeze authority = No: 26/26 (100.00%)
  - Mutable metadata = No: 22/26 (84.62%)

**Gợi ý điều kiện tham khảo để mua new pool (từ nhóm >=5x):**
- Ưu tiên pool có **Quote liquidity không quá thấp** (tránh quá mỏng) nhưng cũng không cần quá lớn (nhiều pool >5x vẫn nằm vùng vài chục–vài trăm SOL).
- Tránh token có **Top1 holder quá cao** (rủi ro xả); nhóm >=5x vẫn có nhiều token top holder cao, nên dùng thêm rule: Top1 < 25–30% và Top3 < 50–60% (tuỳ khẩu vị).
- Bắt buộc các cờ rủi ro: **Mint Authority = No, Freeze Authority = No, Mutable Metadata = No** (tỉ lệ trong nhóm >=5x đang được thống kê ở trên).
- Ưu tiên DEX/pool có swap activity thật ngay sau mở pool (script dùng swap-derived price; nếu không có swap rõ ràng thì khó vào/ra).

## Danh sách token >= 5x (top 30)

| # | Source | Token | Mint | Pool | ATH x | Time-to-ATH | Quote SOL | Top1% | Top3% |
|---:|---|---|---|---|---:|---|---:|---:|---:|
| 1 | Meteora DBC | GREENLAND (GREENLAND) | F4zVqzqGi9yhzXBddjxy8HeBLZCyXLPf2fCi54SX5RTN | 2EP3oNkvkyqz1ANQfjPExxYvhs3UD2h42QeW7v6SjUMZ | 300643.79x | 1h 10m | 80.55 | 98.26 | 99.62 |
| 2 | Meteora DLMM | the memes will continue (Memes) | 5dxdLpp7epQ9hEY14KUtYa8Bj4kb1ebiovyyUyDkbonk | E7VDuw74U4rR5vb5S6Hnv46vPMnyH6Mqp8GWR9F8uvJ5 | 100395.37x | 33m 10s | 239.61 | 4.14 | 8.34 |
| 3 | Meteora DAMM V2 | GREENLAND (GREENLAND) | 79d4dbeWgDCEc8BWz3zzj7fSFdjt8reUYtTgtFpcCska | J8qsh6aqu5B9oV165VDnhiUuWNMkGPNwx6zY1btiBXGr | 56687.25x | 0s | 128.24 | 98.26 | 99.21 |
| 4 | Meteora DAMM V2 | Quote: 171.849333508 SOL ($22,046.55) | Ea5f8gXr46M4saggpaVZJyCr5wRBt8Bs1y1aWpRaWx3u | 61UGB9ycu7fGFmP6LZS13BCpde2b65fqzCHX3NFF8rnR | 10456.43x | 4m 56s | 171.85 | 4.98 | 6.88 |
| 5 | Meteora DAMM V2 | Quote: 184.396894068 SOL ($23,621.24) | 4GJxRtMU2edMYEjx6nZkgpKaiAUj1G49kJqPceEEPGoM | 7QbWKDQXCf8fgj3ECxccboWCvQEMQjFtWYSj6SCa9riu | 5037.42x | 4m 48s | 184.40 | 4.98 | 6.88 |
| 6 | Meteora DAMM V2 | Gold_Cryptoz (Gold) | 6bLQMfeuJqcCCX7KL9Uedm5e7WEGxrzhBwYpJx6fLLp2 | 4MTs26sKg4qoe444PaoobBgf2Co1tsXnFAPpCYSnMXtj | 1257.48x | 22m 4s | 102.69 | 98.73 | 99.85 |
| 7 | PumpSwap | meet dex, he's paid (dex) | FWyLM5Qa7ztKC8NXf2y4QJbNLzY92nsCvwmURWYhYX5 | vAvv4LAaaRwp8NVwqT8iSk79MNxfe45TuH8hfQZaUVF | 683.96x | 1m 0s | 91.88 | 74.97 | 75.95 |
| 8 | PumpSwap | TimeKoin (TK) | 6U9gqagGsceU6X2FwJoCWe34UoW7foCzRAWYfT9rMtEN | Bk2dC8mYaVo9EAcKr2hPpCKN7VR9Ng2e2jUxeLiCQMck | 378.57x | 0s | 137.76 | 65.52 | 66.45 |
| 9 | Meteora DAMM V2 | PuTin Air (PUTIN AIR) | 9tzSYcAH7kiQn1VG1kvy1bWfcTw7wzGxiHbUKbFPQj8D | EZj4sjvRRpK62Gk8Hw18VTx9sTCPnQR3c1cizxMG3e9Q | 328.39x | 32s | 97.55 | 98.75 | 99.83 |
| 10 | PumpSwap | A (A) | Er1GETUoffQ1h8FwnZjvRM7hB3NkdPjvSLuEVJVtQyDg | CFA5xsnwgKM8UjXTQeQnLmtfyCsokP5ekxQXRGpCDPNn | 194.90x | 40s | 295.23 | 29.10 | 30.22 |
| 11 | PumpSwap | BFS (BFS) | FPojbCGAPtVieCspREwFdWLgHL9W2XEvo13pdAKgYF2k | FvW8uahGtdmMcpEzDj7WHWebjEnicb64PN8rB128xx5s | 186.75x | 1m 47s | 29.71 | 4.98 | 6.88 |
| 12 | PumpSwap | 3 Letter Cult (3) | 3572wgMDpkuk2ga9X7o5dN94xjw3HJ7wLBGEPxvwGHix | DqV43rczePB3VfssLu5vLWdzh6MDyuVYtKu4tHCt9ZHv | 169.72x | 6m 30s | 64.94 | 52.52 | 63.26 |
| 13 | Meteora DAMM V2 | PsyopTrump (PsyopTrump) | BjWiE4bw1pZFWXySDzQSmmibuQAn7hY4XYBpUPVzCsWJ | F2sZVHJsvbxh4mp2yuWuvoYi2ErYkztmjYMGVDn5ApMc | 116.15x | 0s | 95.58 | 98.75 | 99.88 |
| 14 | PumpSwap | Quote: 287.990214135 SOL ($36,923.23) | 8AinLThG8AHdcqQ5FhDTR7TZgxJhucBvTTxEQT6ppump | DtFNJRNEFEKv9uxfBJSg2t7faeUA16bNCfawf4kM3nSm | 105.41x | 22m 41s | 287.99 | 7.39 | 14.55 |
| 15 | Meteora DAMM V2 | Quote: 234.724341747 SOL ($30,068.19) | v8iRc9qncKTiMVuCkkaxTS2eGvScHC4CRmDhehorRzd | zYdVA5Y7YP5vkmPdfLE4w6G96imFY5u1j4r1fWYzvbA | 96.73x | 3m 47s | 234.72 | 4.98 | 6.88 |
| 16 | Meteora DAMM V2 | Quote: 128.520440599 SOL ($16,477.61) | 68WFHv1uZeTXSEv8dD3Amj1Wthv8d3VNpZnXi4sJEwDa | 7WKVrUcg1eWrYmrV64i43xN6kkRMqyo15wGqDDiNEYMP | 90.20x | 33m 47s | 128.52 | 4.98 | 6.88 |
| 17 | Meteora DAMM V2 | Quote: 64.383926504 SOL ($8,259.81) | GsSiq4TMVnX68xeZ9U6F4svPcXPRRBqBHYsZsrbpUeov | Hz1MFLBouL639UY98P7eAkqiGkBruqC5XJuDi1U6U3HH | 81.39x | 0s | 64.38 | 5.06 | 6.97 |
| 18 | Meteora DLMM | How to fix your life in 1 day (FIX) | 5qcMUEJDEfpfKhRetgAYgEP7diwCfD8dW8wKKRPwBAGS | Hh7kL5QuVeQDDeQDxnbUyiTjNpoVY61YRvnTk2BNKTAc | 78.00x | 0s | 0.00 | 8.76 | 13.69 |
| 19 | Meteora DAMM V2 | PsyopTrump (PsyopTrump) | jaoJPkTRxKUYL4UmABSgpddbTxUGDKCwugQTNRHwBZD | 255SLbr9iLYNw9ZCQhcKAyMv3SLrRuDgwsak5H3242nu | 73.15x | 0s | 87.12 | 67.25 | 99.72 |
| 20 | Meteora DAMM V2 | Quote: 83.377347074 SOL ($10,689.81) | B6y7fzY8sHsWa6N2paG4m3dUbCGpt4E4QQiDvjkDDeKL | Yu9GuKV5TeW3fjRmFG5F9nmaUnMZwzjBJs86tPLeiLS | 60.84x | 33m 55s | 83.38 | 4.98 | 6.88 |
| 21 | Meteora DAMM V2 | Quote: 249.872749191 SOL ($32,056.17) | GTvsnToBPXKbbhKCZER8geAsqHS9WSSEswQpAfJyXBwB | EyY2bSEQe4ckvxb4SUvmDu1HLbvkytP4fraHAzqM5W9Y | 50.18x | 0s | 249.87 | 4.98 | 6.88 |
| 22 | Meteora DLMM | Seeker (SKR) | SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3 | DdGV4neesEuQUS5cX3x9A9An5i6BBJkPhHEN6PA3aRkf | 36.55x | 30m 41s | 588.89 | 35.56 | 44.10 |
| 23 | PumpSwap | BFS (BFS) | fYDpLn4ao61y73iRsaPzJVyDoaL35DvZc31eMxa148b | HqUFfL9TVYACeBNtdj1dQy2GmAJRzJ4N71xz3P7uwtuq | 22.19x | 6m 1s | 109.55 | 4.98 | 6.90 |
| 24 | PumpSwap | AIRBNB (AIRBNB) | 3qokVVtqNoLzxw7dMjjhVhMeCTKhqBwB3ZhvqZU53sGH | 8oY8AWZSDxPqXujdNsLQ54RdLMCXqRmKv8LteMMyzJax | 19.44x | 41s | 108.61 | 77.25 | 78.59 |
| 25 | Raydium AMM | Tyga's & Kylie's Dog (ROLLY) | CgopRiZx6ap8nwSSiEFvA43WUXxrGkQn8efW6axJpump | CwV6xbrGy9McXFGL4GAnqHDjjo16xmnUhcM27bVt5h3s | 16.43x | 26s | 129.50 | 14.38 | 18.91 |
| 26 | PumpSwap | surge THE MEMES WILL CONTINUE Lp (MEMES) | DPco4UMtPQofof6AD8qfBSZCeNLPoCL8Z9W6VXZhFzMJ | 6LKDhDmK1oGyZfYuHdy92LMvyQdrkoHtgv3o3HJn5p7M | 14.70x | 2m 36s | 283.94 | 20.65 | 29.47 |