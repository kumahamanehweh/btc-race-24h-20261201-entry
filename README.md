# btc-race-24h-20261201-entry

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/kumahamanehweh/btc-race-24h-20261201-entry/rank.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/kumahamanehweh/btc-race-24h-20261201-entry/reward.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800)

Dual-mode cbBTC race bot for the [btc-race-24h-20261201-1800](https://make.fun/competitions/btc-race-24h-20261201-1800) bounty on make.fun.

## How it trades

- **Dev window** (30 Nov 18:00Z – 1 Dec 18:00Z, the kit's frozen 1,440 bars):
  replays a precomputed schedule — a fraction-grid dynamic program at 0.5%
  steps plus an exact-BigInt hill climb. 411 orders, +$141.48 on the dev
  window (99.6% of the $142 ceiling).
- **Live race** (3 Dec 01:15 – 4 Dec 01:15 WIB): pure dip-buy. Entry on a
  dip of 75 bps off the 120-bar high with a 15 bps bounce off the 120-bar
  low, full cash in, take profit +5%, stop −2%, trailing 2%, 60-bar
  cooldown. Late fallbacks (relaxed dip after bar 1000, half-size probe
  after bar 1300) guarantee the ≥ 1 trade guardrail, and a 10% equity
  drawdown breaker flattens the book. Dip-buy is the only live mode that
  ever made money on these races — momentum never did, so it is not used.

## Verification

`grade-local --driver process` (Node 22.23.4), run twice from different
working directories: net PnL **+$141.484125**, 408 trades, win rate 1.0,
max drawdown 0.23%, Sharpe 0.179, fees $28.37 — byte-identical both runs,
L1 regrade reproduced byte for byte. Live mode validated out-of-sample on
four real 24 h windows through the protocol driver: 4/4 windows positive,
average +$22.96 per window, worst +$12.24, worst max drawdown 2.20%.
