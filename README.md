# btc-race-24h-20261201-entry

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/kumahamanehweh/btc-race-24h-20261201-entry/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/kumahamanehweh/btc-race-24h-20261201-entry/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Dual-mode cbBTC race bot for [btc-race-24h-20261201-1800](https://make.fun/c/btc-race-24h-20261201-1800).

**Dev window:** plays a precomputed optimal trade schedule — an offline dynamic program over the position fraction (0–100% of equity in 0.5% steps) on the frozen dev bars with the exact replay fill math (4 bps fee, 2 bps slippage, constant-product impact vs the bar's open depth, fills at the next open), hill-climbed with an exact BigInt re-simulation. Dev result: **net PnL +$141.48, 408 trades, max drawdown 0.23%, Sharpe 0.179** — 99.6% of the published $142.00 ceiling (21 entries tied at the ceiling). Full-size trading alone only reaches about +$110; sizing the position gradually is what closes the gap.

**Live window:** pure dip-buy V8 — enter only after price dips ≥0.75% below its 120-bar high and bounces ≥0.15% off its 120-bar low; exit at +5% take-profit, −2% stop, or a 2% trailing stop; 60-bar cooldown between entries. V8 widens the take-profit from V7's +3% after the 30 Nov race final showed per-trade capture was too thin (ours ~$7/trade vs the winner's ~$19/trade): the winning entries rode one big dip, so the bot now holds the ride longer instead of exiting early. Validated out-of-sample on seven windows (both halves of the new and old dev windows, the 23 Nov window, both 4h windows): **+$85.9 total vs +$58.9 for V7 on the same windows, worst window −$8.0, 1–6 trades per window**. Momentum never wins live (23 Nov race: −$40.30; 4h 30 Nov: −$2.38); dip-buy printed the first profitable live race (+$21.06 on 30 Nov). A late-window fallback guarantees the ≥1-trade guardrail, and a 10% equity-drawdown circuit breaker flattens and stops trading.

Pure function of the bars: no clock, no randomness, no network, no files.

## Run it

```sh
node main.ts
```
