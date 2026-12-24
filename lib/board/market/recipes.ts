import { fetchFred } from "../sources/fred.ts"
import { fetchYahooDaily, type DailyBars } from "../sources/yahoo.ts"
import {
  carryForward, changeAbs, changePct, combine, drawdown, mapValues, ratio, realizedVolatility, sma,
} from "../stats.ts"
import { netLiquidity } from "../crypto/series.ts"
import type { Point } from "../types.ts"

const QUARTER_SESSIONS = 65
const YEAR_SESSIONS = 252

export const SECTOR_ETFS = ["XLK", "XLF", "XLV", "XLY", "XLP", "XLE", "XLI", "XLB", "XLU", "XLRE", "XLC"]

/** One instance per request, so recipes that share an input trigger a single download. */
export function createMarketData() {
  const cache = new Map<string, Promise<unknown>>()
  const once = <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const existing = cache.get(key) as Promise<T> | undefined
    if (existing) return existing
    const pending = load()
    cache.set(key, pending)
    return pending
  }
  return {
    yahoo: (symbol: string): Promise<DailyBars> => once(`yahoo:${symbol}`, () => fetchYahooDaily(symbol)),
    fred: (id: string): Promise<Point[]> => once(`fred:${id}`, () => fetchFred(id, "2005-01-01")),
  }
}

type MarketData = ReturnType<typeof createMarketData>
export type Recipe = (data: MarketData) => Promise<Point[]>

const fredLevel = (id: string): Recipe => ({ fred }) => fred(id)
const fredChange = (id: string, lag: number): Recipe => async ({ fred }) => changeAbs(await fred(id), lag)
const fredGrowth = (id: string, lag: number): Recipe => async ({ fred }) => changePct(await fred(id), lag)
const quote = (symbol: string): Recipe => async ({ yahoo }) => (await yahoo(symbol)).close
const quoteChange = (symbol: string, lag = QUARTER_SESSIONS): Recipe => async ({ yahoo }) =>
  changePct((await yahoo(symbol)).adjusted, lag)
const relativeStrength = (a: string, b: string): Recipe => async ({ yahoo }) => {
  const [left, right] = await Promise.all([yahoo(a), yahoo(b)])
  return changePct(ratio(left.adjusted, right.adjusted), QUARTER_SESSIONS)
}
const vsAverage = (symbol: string, days: number): Recipe => async ({ yahoo }) => {
  const { close } = await yahoo(symbol)
  return ratio(close, sma(close, days))
}
/** Three-month change compounded to a yearly pace. */
const annualisedQuarter = (id: string): Recipe => async ({ fred }) =>
  mapValues(changePct(await fred(id), 3), (value) => ((1 + value / 100) ** 4 - 1) * 100)

const usNetLiquidity = async ({ fred }: MarketData): Promise<Point[]> => {
  const [assets, cash, repo] = await Promise.all([fred("WALCL"), fred("WTREGEN"), fred("RRPONTSYD")])
  return netLiquidity(assets, cash, repo)
}

const DAYS_TO_NEXT_QUARTERLY = 200
const DAYS_TO_NEXT_MONTHLY = 75

export const MARKET_RECIPES: Record<string, Recipe> = {
  spx200d: vsAverage("^GSPC", 200),
  spxCross: async ({ yahoo }) => {
    const { close } = await yahoo("^GSPC")
    return ratio(sma(close, 50), sma(close, 200))
  },
  spxMomentum: async ({ yahoo }) => {
    const { close } = await yahoo("^GSPC")
    const month = 21
    return changePct(close, YEAR_SESSIONS - month).map((point, index) => ({
      time: close[index + YEAR_SESSIONS]?.time ?? Number.NaN,
      value: point.value,
    })).filter((point) => Number.isFinite(point.time))
  },
  ndx200d: vsAverage("^NDX", 200),
  spx200w: vsAverage("^GSPC", 1_000),
  spxDrawdown: async ({ yahoo }) => drawdown((await yahoo("^GSPC")).close),
  sectorBreadth: async ({ yahoo }) => {
    const sectors = await Promise.all(SECTOR_ETFS.map(yahoo))
    const votes = new Map<number, number[]>()
    for (const { close } of sectors) {
      for (const { time, value } of ratio(close, sma(close, 200))) votes.set(time, [...(votes.get(time) ?? []), Number(value > 1)])
    }
    return [...votes]
      .filter(([, flags]) => flags.length >= 9)
      .sort(([a], [b]) => a - b)
      .map(([time, flags]) => ({ time, value: (flags.reduce((sum, flag) => sum + flag, 0) / flags.length) * 100 }))
  },
  equalWeight: relativeStrength("RSP", "SPY"),
  smallCaps: relativeStrength("IWM", "SPY"),
  semiconductors: relativeStrength("SMH", "SPY"),
  highBeta: relativeStrength("SPHB", "SPLV"),
  cyclicals: relativeStrength("XLY", "XLP"),
  emergingMarkets: relativeStrength("EEM", "SPY"),

  buffett: async ({ fred }) => {
    const [equities, gdp] = await Promise.all([fred("NCBEILQ027S"), fred("GDP")])
    return combine(equities, carryForward(gdp, equities, DAYS_TO_NEXT_QUARTERLY), (value, output) => (value / 1_000 / output) * 100)
  },
  tobinQ: async ({ fred }) => {
    const [equities, netWorth] = await Promise.all([fred("NCBEILQ027S"), fred("TNWMVBSNNCB")])
    return combine(equities, carryForward(netWorth, equities, DAYS_TO_NEXT_QUARTERLY), (value, worth) => value / 1_000 / worth)
  },

  vix: quote("^VIX"),
  vixTerm: async ({ yahoo }) => {
    const [spot, threeMonth] = await Promise.all([yahoo("^VIX"), yahoo("^VIX3M")])
    return ratio(spot.close, threeMonth.close)
  },
  vvix: quote("^VVIX"),
  skewIndex: quote("^SKEW"),
  moveIndex: quote("^MOVE"),
  spxRealisedVol: async ({ yahoo }) => realizedVolatility((await yahoo("^GSPC")).close, 21, YEAR_SESSIONS),
  spxVolPremium: async ({ yahoo }) => {
    const [vix, spx] = await Promise.all([yahoo("^VIX"), yahoo("^GSPC")])
    return combine(vix.close, realizedVolatility(spx.close, 21, YEAR_SESSIONS), (implied, actual) => implied - actual)
  },

  hySpread: fredLevel("BAMLH0A0HYM2"),
  igSpread: fredLevel("BAMLC0A0CM"),
  nationalConditions: fredLevel("NFCI"),
  stressIndex: fredLevel("STLFSI4"),
  lendingStandards: fredLevel("DRTSCILM"),
  creditAppetite: relativeStrength("HYG", "IEF"),
  cardDelinquency: fredLevel("DRCCLACBS"),

  fedFunds: fredLevel("DFF"),
  realPolicyRate: async ({ fred }) => {
    const [funds, prices] = await Promise.all([fred("DFF"), fred("PCEPILFE")])
    return combine(funds, carryForward(changePct(prices, 12), funds, DAYS_TO_NEXT_MONTHLY), (rate, inflation) => rate - inflation)
  },
  pricedCuts: async ({ fred }) => {
    const [twoYear, funds] = await Promise.all([fred("DGS2"), fred("DFF")])
    return combine(twoYear, funds, (yieldNow, rate) => yieldNow - rate)
  },
  tenYear: fredLevel("DGS10"),
  tenYear13w: fredChange("DGS10", QUARTER_SESSIONS),
  realTenYear: fredLevel("DFII10"),
  realTenYear13w: fredChange("DFII10", QUARTER_SESSIONS),
  termPremium: fredLevel("THREEFYTP10"),
  curve2s10s: fredLevel("T10Y2Y"),
  curve3m10y: fredLevel("T10Y3M"),

  netLiquidity: usNetLiquidity,
  netLiquidity13w: async (data) => changePct(await usNetLiquidity(data), 13),
  m2Growth: fredGrowth("M2SL", 12),
  bankReserves13w: fredGrowth("WRESBAL", 13),
  reverseRepo: fredLevel("RRPONTSYD"),
  treasuryCash13w: async ({ fred }) => mapValues(changeAbs(await fred("WTREGEN"), 13), (value) => value / 1_000),
  bankCredit: fredGrowth("TOTBKCR", 52),

  payrolls3m: async ({ fred }) => sma(changeAbs(await fred("PAYEMS"), 1), 3),
  joblessClaims: async ({ fred }) => mapValues(sma(await fred("ICSA"), 4), (value) => value / 1_000),
  sahmRule: fredLevel("SAHMREALTIME"),
  unemployment: fredLevel("UNRATE"),
  industrialProduction: fredGrowth("INDPRO", 12),
  realRetailSales: fredGrowth("RRSFS", 12),
  buildingPermits: fredGrowth("PERMIT", 12),
  activityIndex: fredLevel("CFNAIMA3"),
  gdpNow: fredLevel("GDPNOW"),

  headlineCpi: fredGrowth("CPIAUCSL", 12),
  coreCpi3m: annualisedQuarter("CPILFESL"),
  corePce: fredGrowth("PCEPILFE", 12),
  stickyCpi: fredLevel("CORESTICKM159SFRBATL"),
  breakeven5y: fredLevel("T5YIE"),
  forward5y5y: fredLevel("T5YIFR"),
  wageGrowth: fredGrowth("CES0500000003", 12),
  oil: quoteChange("CL=F", YEAR_SESSIONS),

  dollar13w: quoteChange("DX-Y.NYB"),
  copperGold13w: async ({ yahoo }) => {
    const [copper, gold] = await Promise.all([yahoo("HG=F"), yahoo("GC=F")])
    return changePct(ratio(copper.close, gold.close), QUARTER_SESSIONS)
  },
  gold13w: quoteChange("GC=F"),
}
