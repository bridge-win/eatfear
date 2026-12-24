# Signal board: research, method and data sources

Written 24 December 2026. Covers `/crypto`, `/stock`, `/macro`, `/home` and `/methodology`.

## What was wrong before

| Finding | Effect |
| --- | --- |
| `/crypto` opened on an empty chart plus a list of about 110 raw series names | Nothing to read without setup |
| No realized-cap valuation, exchange flows, CME positioning, Coinbase premium or net liquidity | The strongest cycle data was missing |
| Fixed top and bottom thresholds | None of the top thresholds in our checklist fired at the October 2025 high |
| `/api/crypto/regime-score` timed out after 10 seconds | One slow source blanked the whole card |
| Paired charts shared one price scale | One of the two lines was drawn flat (S&P 500 with Nasdaq, for example) |
| Chart colours followed the operating system, not the site theme | Axis labels were invisible in dark mode on a light system |
| DVOL history was cut at 1,000 days | Longer ranges lost their left side |

## What comparable products do well

| Product | Worth copying | Weakness we avoid |
| --- | --- | --- |
| [Glassnode](https://research.glassnode.com/) | Reads the market through cost-basis price levels first | Best data is behind a paid plan |
| [CryptoQuant Bull Score](https://docs.cryptoquant.com/v2/community/bitcoin-bull-score.md) | One 0-100 regime number built from ten signals | Counts signals as on or off, so near misses vanish |
| [CoinGlass peak signals](https://docs.coinglass.com/reference/bull-market-peak-indicator) | Shows how far each metric is from its threshold | Tops only; [0 of 30 had fired](https://yellow.com/news/bitcoin-peak-indicators-flash-early-warnings-as-coinglass-shows-0-of-30-top-signals-triggered) by 25 November 2025, after the high |
| [CBBI](https://colintalkscrypto.com/cbbi/) | Open source, equal treatment of nine cycle metrics | Several inputs carry the same information |
| [Bitcoin Magazine Pro](https://www.bitcoinmagazinepro.com/charts/) | Wide chart library, each with an explanation | No single view that ties the charts together |

## Method

1. **Two questions, two scores.** Valuation (cheap to expensive) and tailwind (headwind to tailwind). Together they give four states.
2. **Ranks instead of thresholds.** Each metric is ranked inside its own trailing window: 4 years for Bitcoin, 10 for equities and macro. Peak MVRV fell from 7.7 to 4.7, 4.0 and 2.8 over four cycles, so a fixed level stops working.
3. **No look-ahead (前视偏差).** Every historical rank and the power-law fit use only earlier data. Tests enforce this.
4. **Fixed inputs.** The headline uses five metrics per axis, equal weights, one source. The set was chosen before looking at results and was not tuned.
   - Valuation: MVRV, Mayer Multiple, price / 200-week average, Puell Multiple, power-law deviation.
   - Tailwind: 4-week momentum, 90-day momentum, 50/200-day ratio, realized cap (已实现市值) 30-day change, active address momentum.
5. **Other groups confirm or contradict.** They have their own scores and never change the headline.
6. **Gaps are shown.** A metric whose source fails is listed as missing.

### Track record, May 2015 to December 2026

Computed from live data on 24 December 2026. The page recomputes this table on every refresh.

| State | Visits | 90-day median | 90-day wins | 1-year median | 1-year wins | Typical worst dip in the year |
| --- | --- | --- | --- | --- | --- | --- |
| Cheap and strengthening | 11 | +19% | 79% | +143% | 100% | -7% |
| Cheap but still weakening | 16 | +9% | 58% | +99% | 84% | -17% |
| Expensive but still rising | 13 | +12% | 62% | +29% | 62% | -21% |
| Expensive and weakening | 16 | -7% | 42% | -26% | 29% | -49% |
| All days | - | +10% | 60% | +74% | 71% | -19% |

Limits: days inside a state overlap, so the real sample is the number of visits. The period covers fewer than three cycles of an asset that mostly rose. Fees and slippage are not included. This is a description of the past, not a trading rule.

## Data sources

| Source | Key | Used for | Notes |
| --- | --- | --- | --- |
| Coin Metrics Community | No | MVRV, realized cap, exchange balances and flows, miners, addresses | CC BY-NC 4.0: attribution required, **commercial use needs a licence** |
| CFTC COT | No | CME asset manager and hedge fund positioning | Weekly, 3-day lag |
| Coinbase + OKX | No | Coinbase premium, adjusted for the USDT price | Both at the 00:00 UTC close |
| Kraken Futures | No | Funding rate history | About one year of history; serves US regions, where Binance does not |
| OKX statistics | No | Open interest, taker ratio, long/short ratio | About 180 days only |
| Deribit | No | DVOL, skew, term structure, max pain, futures basis | Surface metrics are snapshots |
| DefiLlama | No | Stablecoins, TVL, DEX volume | |
| Yahoo Finance | No | ETFs, indices, volatility indices, commodities | Unofficial endpoint |
| FRED | Optional | Liquidity, rates, credit, growth, inflation | Falls back to the public CSV export |
| alternative.me, Wikimedia | No | Fear & Greed, public attention | |
| CoinGlass | Paid | ETF net flow | Shown only when `COINGLASS_API_KEY` is set |

Considered and not used: BGeometrics (free tier is 15 requests a day and republishing needs a paid add-on), Glassnode and CryptoQuant APIs (paid), Farside (no API).

## Code map

| Path | Role |
| --- | --- |
| `lib/board/*/definitions.ts` | Metric registry: name, logic, use, formula, source. Cards, detail view and dictionary all read it |
| `lib/board/sources/` | One adapter per provider, returns plain daily points |
| `lib/board/crypto/series.ts`, `lib/board/market/recipes.ts` | Pure transforms from raw data to metrics |
| `lib/board/stats.ts`, `build.ts`, `regime.ts` | Ranks, scores, regimes, track record |
| `app/api/board/` | One route per group, so a slow source cannot block the page |
| `components/board/` | UI |
| `scripts/check-board-sources.ts` | Loads every metric from live sources: `pnpm check:board` |

To add a metric: add a definition, add its transform or recipe, run `pnpm test` and `pnpm check:board`.
