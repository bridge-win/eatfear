import { fetchBitcoinEtfFlowHistory } from "../../data-sources/coinglass.ts"
import { fetchCoinMetrics } from "../sources/coinmetrics.ts"
import { fetchDvol, fetchFuturesBasis, fetchOptionQuotes, summarizeOptions } from "../sources/deribit.ts"
import { fetchBitmexFunding, fetchCoinbaseDaily, fetchOkxDailyUtc, fetchOkxPositioning } from "../sources/exchanges.ts"
import { fetchFred } from "../sources/fred.ts"
import {
  fetchCmeBitcoinCot, fetchDefiTvl, fetchDexVolume, fetchFearGreed, fetchStablecoinSupply, fetchWikipediaViews,
} from "../sources/public.ts"
import { fetchYahooDaily } from "../sources/yahoo.ts"
import { toDaily } from "../stats.ts"
import type { Point } from "../types.ts"
import {
  derivativeSeries, flowSeries, macroSeries, minerSeries, onchainSeries, sentimentSeries, trendSeries, valuationSeries,
  volatilitySeries, type SeriesMap,
} from "./series.ts"

/** Long enough for a four-year rank on every date of a four-year chart. */
const PREMIUM_DAYS = 1_500
const FUNDING_DAYS = 1_825

const SPOT_ETFS = ["IBIT", "FBTC", "ARKB", "BITB", "GBTC", "BTC", "HODL"]

const btc = <M extends string>(...metrics: M[]) => fetchCoinMetrics("btc", metrics)
const btcPrice = () => btc("PriceUSD").then((series) => series.PriceUSD)

const snapshot = (value: number | null): Point[] => (value === null ? [] : [{ time: Date.now(), value }])

async function fetchEtfNetFlow(): Promise<Point[]> {
  const key = process.env.COINGLASS_API_KEY
  if (!key) return []
  const flows = await fetchBitcoinEtfFlowHistory(key, 3_600)
  return "sortedDaysAsc" in flows
    ? toDaily(flows.sortedDaysAsc.map((day) => ({ time: Number(day.timestamp), value: Number(day.flow_usd) })))
    : []
}

export const loadChain = async () => {
  const raw = await btc("PriceUSD", "CapMrktCurUSD", "CapMVRVCur", "IssTotUSD", "AdrActCnt")
  return {
    price: raw.PriceUSD,
    marketCap: raw.CapMrktCurUSD,
    mvrv: raw.CapMVRVCur,
    issuanceUsd: raw.IssTotUSD,
    activeAddresses: raw.AdrActCnt,
  }
}

export const CRYPTO_LOADERS: Record<string, () => Promise<SeriesMap>> = {
  async valuation() {
    const chain = await loadChain()
    return valuationSeries(chain, chain.issuanceUsd)
  },

  async trend() {
    return trendSeries(await btcPrice())
  },

  async onchain() {
    const [chain, activity, exchange] = await Promise.all([
      loadChain(),
      btc("AdrBalCnt", "TxCnt", "SplyCur"),
      fetchCoinMetrics("btc", ["SplyExNtv", "FlowInExNtv", "FlowOutExNtv"], "2017-01-01"),
    ])
    return onchainSeries({
      ...chain,
      fundedAddresses: activity.AdrBalCnt,
      transactions: activity.TxCnt,
      supply: activity.SplyCur,
      exchangeBalance: exchange.SplyExNtv,
      exchangeInflow: exchange.FlowInExNtv,
      exchangeOutflow: exchange.FlowOutExNtv,
    })
  },

  async flows() {
    const [chain, eth, coinbaseBtcUsd, coinbaseUsdtUsd, okxBtcUsdt, etfs, etfNetFlow, cot, stablecoins, defiTvl, dexVolume] =
      await Promise.all([
        btc("PriceUSD", "CapMrktCurUSD"),
        fetchCoinMetrics("eth", ["PriceUSD"], "2016-01-01"),
        fetchCoinbaseDaily("BTC-USD", PREMIUM_DAYS),
        fetchCoinbaseDaily("USDT-USD", PREMIUM_DAYS),
        fetchOkxDailyUtc("BTC-USDT", PREMIUM_DAYS),
        Promise.all(SPOT_ETFS.map((symbol) => fetchYahooDaily(symbol, "5y"))),
        fetchEtfNetFlow(),
        fetchCmeBitcoinCot(),
        fetchStablecoinSupply(),
        fetchDefiTvl(),
        fetchDexVolume(),
      ])
    /** GBTC traded over the counter before spot ETFs launched; earlier volume is not comparable. */
    const etfLaunch = Date.UTC(2024, 0, 11)
    return flowSeries({
      price: chain.PriceUSD,
      marketCap: chain.CapMrktCurUSD,
      ethPrice: eth.PriceUSD,
      coinbaseBtcUsd,
      coinbaseUsdtUsd,
      okxBtcUsdt,
      etfDollarVolumes: etfs.map((bars) => bars.dollarVolume.filter((point) => point.time >= etfLaunch)),
      etfNetFlow,
      cmeOpenInterest: cot.openInterest,
      cmeAssetManagers: cot.assetManagerNet,
      cmeLeveraged: cot.leveragedNet,
      stablecoins,
      defiTvl,
      dexVolume,
    })
  },

  async macro() {
    const [price, fedAssets, treasuryAccount, reverseRepo, realYield10y, yield2y, spread, conditions, m2, curve, dxy, qqq, vix, gold] =
      await Promise.all([
        btcPrice(),
        fetchFred("WALCL"),
        fetchFred("WTREGEN"),
        fetchFred("RRPONTSYD"),
        fetchFred("DFII10"),
        fetchFred("DGS2"),
        fetchFred("BAMLH0A0HYM2"),
        fetchFred("NFCI"),
        fetchFred("M2SL"),
        fetchFred("T10Y2Y"),
        fetchYahooDaily("DX-Y.NYB"),
        fetchYahooDaily("QQQ"),
        fetchYahooDaily("^VIX"),
        fetchYahooDaily("GC=F"),
      ])
    return macroSeries({
      price,
      fedAssets,
      treasuryAccount,
      reverseRepo,
      realYield10y,
      yield2y,
      dollarIndex: dxy.close,
      highYieldSpread: spread,
      financialConditions: conditions,
      m2,
      nasdaq: qqq.adjusted,
      vix: vix.close,
      curve,
      gold: gold.close,
    })
  },

  async derivatives() {
    const [cap, funding8hPct, positioning, basis] = await Promise.all([
      btc("CapMrktCurUSD"),
      fetchBitmexFunding(FUNDING_DAYS),
      fetchOkxPositioning("BTC"),
      fetchFuturesBasis(),
    ])
    return {
      ...derivativeSeries({ marketCap: cap.CapMrktCurUSD, funding8hPct, ...positioning }),
      futuresBasis: snapshot(basis),
    }
  },

  async volatility() {
    const [price, dvol, quotes] = await Promise.all([btcPrice(), fetchDvol(), fetchOptionQuotes()])
    const surface = summarizeOptions(quotes, Date.now())
    return {
      ...volatilitySeries(price, dvol),
      skew25: snapshot(surface.skew25),
      termSlope: snapshot(surface.termSlope),
      putCallOi: snapshot(surface.putCallOi),
      maxPainGap: snapshot(surface.maxPainGap),
    }
  },

  async sentiment() {
    const [price, fearGreed, views] = await Promise.all([btcPrice(), fetchFearGreed(), fetchWikipediaViews("Bitcoin")])
    return sentimentSeries(price, fearGreed, views)
  },

  async miners() {
    const raw = await btc("PriceUSD", "IssTotUSD", "IssTotNtv", "FeeTotNtv", "HashRate")
    return minerSeries({
      price: raw.PriceUSD,
      issuanceUsd: raw.IssTotUSD,
      issuanceBtc: raw.IssTotNtv,
      feesBtc: raw.FeeTotNtv,
      hashrateTh: raw.HashRate,
    })
  },
}
