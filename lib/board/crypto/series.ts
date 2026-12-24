import {
  DAY_MS, carryForward, changeAbs, changePct, combine, correlation, drawdown, expandingPowerLaw, mapValues, rangePosition,
  ratio, realizedVolatility, rollingSum, rsi, sma, toWeekly, zScore,
} from "../stats.ts"
import type { Point } from "../types.ts"

/** Pure transforms from raw daily inputs to metric series, keyed by metric id. No I/O here. */
export type SeriesMap = Record<string, Point[]>

export const BITCOIN_GENESIS_MS = Date.UTC(2009, 0, 3)
/** Current-generation efficiency only describes the fleet since the 2024 halving. */
const COST_MODEL_START_MS = Date.UTC(2024, 3, 20)
const COST_MODEL = { joulesPerTh: 21, usdPerKwh: 0.05, overhead: 1.8 }

export interface ChainInputs {
  price: Point[]
  marketCap: Point[]
  mvrv: Point[]
}

export const realizedCap = ({ marketCap, mvrv }: ChainInputs): Point[] => ratio(marketCap, mvrv)
export const realizedPrice = ({ price, mvrv }: ChainInputs): Point[] => ratio(price, mvrv)

function expandingDeviation(points: Point[]): Point[] {
  let mean = 0
  let squares = 0
  return points.map(({ time, value }, index) => {
    const delta = value - mean
    mean += delta / (index + 1)
    squares += delta * (value - mean)
    return { time, value: Math.sqrt(squares / (index + 1)) }
  })
}

export function ahr999(price: Point[]): Point[] {
  const geometricMean = mapValues(sma(mapValues(price, Math.log), 200), Math.exp)
  const vsAverageCost = ratio(price, geometricMean)
  const vsGrowthCurve = price.map(({ time, value }) => {
    const age = (time - BITCOIN_GENESIS_MS) / DAY_MS
    return { time, value: value / 10 ** (5.84 * Math.log10(age) - 17.01) }
  })
  return combine(vsAverageCost, vsGrowthCurve, (cost, growth) => cost * growth)
}

export function valuationSeries(inputs: ChainInputs, issuanceUsd: Point[]): SeriesMap {
  const { price, marketCap, mvrv } = inputs
  const paperProfit = combine(marketCap, realizedCap(inputs), (market, realized) => market - realized)
  let issued = 0
  const cumulativeIssuance = issuanceUsd.map(({ time, value }) => ({ time, value: (issued += value) }))
  return {
    mvrv,
    mvrvZ: ratio(paperProfit, expandingDeviation(marketCap).slice(365)),
    mvrvZ2y: zScore(mvrv, 730),
    nupl: mapValues(mvrv, (value) => 1 - 1 / value),
    mayer: ratio(price, sma(price, 200)),
    ma200w: ratio(price, sma(price, 1_400)),
    ma2y: ratio(price, sma(price, 730)),
    piCycle: combine(sma(price, 111), sma(price, 350), (short, long) => short / (2 * long)),
    powerLaw: ratio(price, expandingPowerLaw(price, BITCOIN_GENESIS_MS)),
    ahr999: ahr999(price),
    thermoCap: ratio(marketCap, cumulativeIssuance.slice(365)),
    drawdown: drawdown(price),
  }
}

export function trendSeries(price: Point[]): SeriesMap {
  return {
    mom28: changePct(price, 28),
    mom90: changePct(price, 90),
    mom365: changePct(price, 365),
    maCross: ratio(sma(price, 50), sma(price, 200)),
    bullBand: ratio(price, sma(price, 140)),
    range55: rangePosition(price, 55),
    sharpe1y: ratio(changePct(price, 365), realizedVolatility(price, 365, 365)),
    rsiDaily: rsi(price),
    rsiWeekly: rsi(toWeekly(price)),
  }
}

const activityMomentum = (points: Point[]): Point[] => ratio(sma(points, 30), sma(points, 365))
const puellMultiple = (issuanceUsd: Point[]): Point[] => ratio(issuanceUsd, sma(issuanceUsd, 365))

/**
 * Inputs of the headline regime, fixed in advance: five well-known metrics per axis, equal weights, nothing fitted.
 * All come from one source with history since 2010, so the live score and its track record use identical data.
 */
export function coreSeries(chain: ChainInputs & { issuanceUsd: Point[]; activeAddresses: Point[] }): {
  valuation: SeriesMap
  tailwind: SeriesMap
} {
  const { mvrv, mayer, ma200w, powerLaw } = valuationSeries(chain, chain.issuanceUsd)
  const { mom28, mom90, maCross } = trendSeries(chain.price)
  return {
    valuation: { mvrv, mayer, ma200w, powerLaw, puell: puellMultiple(chain.issuanceUsd) },
    tailwind: {
      mom28,
      mom90,
      maCross,
      realizedCap30d: changePct(realizedCap(chain), 30),
      activeMomentum: activityMomentum(chain.activeAddresses),
    },
  }
}

export interface OnchainInputs extends ChainInputs {
  activeAddresses: Point[]
  fundedAddresses: Point[]
  transactions: Point[]
  supply: Point[]
  exchangeBalance: Point[]
  exchangeInflow: Point[]
  exchangeOutflow: Point[]
}

export function onchainSeries(inputs: OnchainInputs): SeriesMap {
  return {
    realizedCap30d: changePct(realizedCap(inputs), 30),
    mvrvMomentum: ratio(inputs.mvrv, sma(inputs.mvrv, 365)),
    activeMomentum: activityMomentum(inputs.activeAddresses),
    txMomentum: activityMomentum(inputs.transactions),
    holders90d: changePct(inputs.fundedAddresses, 90),
    exchangeShare: combine(inputs.exchangeBalance, inputs.supply, (held, supply) => (held / supply) * 100),
    exchangeBalance30d: changePct(inputs.exchangeBalance, 30),
    exchangeNetflow7d: rollingSum(combine(inputs.exchangeInflow, inputs.exchangeOutflow, (inflow, outflow) => inflow - outflow), 7),
  }
}

export interface MinerInputs {
  price: Point[]
  issuanceUsd: Point[]
  issuanceBtc: Point[]
  feesBtc: Point[]
  hashrateTh: Point[]
}

export function minerSeries({ price, issuanceUsd, issuanceBtc, feesBtc, hashrateTh }: MinerInputs): SeriesMap {
  const feesUsd = combine(feesBtc, price, (fees, spot) => fees * spot)
  const revenue = combine(issuanceUsd, feesUsd, (issuance, fees) => issuance + fees)
  const smoothHashrate = sma(hashrateTh, 30)
  const dailyPowerCost = mapValues(
    smoothHashrate,
    (terahash) => ((terahash * 86_400 * COST_MODEL.joulesPerTh) / 3.6e6) * COST_MODEL.usdPerKwh * COST_MODEL.overhead,
  )
  const costPerCoin = ratio(dailyPowerCost, sma(issuanceBtc, 30)).filter((point) => point.time >= COST_MODEL_START_MS)
  return {
    puell: puellMultiple(issuanceUsd),
    costRatio: ratio(price, costPerCoin),
    hashRibbon: ratio(smoothHashrate, sma(hashrateTh, 60)),
    hashPrice: combine(sma(revenue, 7), sma(hashrateTh, 7), (usd, terahash) => usd / (terahash / 1_000)),
    hashrate90d: changePct(smoothHashrate, 90),
    feeShare: combine(sma(feesUsd, 30), sma(revenue, 30), (fees, total) => (fees / total) * 100),
  }
}

export interface FlowInputs {
  marketCap: Point[]
  price: Point[]
  ethPrice: Point[]
  coinbaseBtcUsd: Point[]
  coinbaseUsdtUsd: Point[]
  okxBtcUsdt: Point[]
  etfDollarVolumes: Point[][]
  etfNetFlow: Point[]
  cmeOpenInterest: Point[]
  cmeAssetManagers: Point[]
  cmeLeveraged: Point[]
  stablecoins: Point[]
  defiTvl: Point[]
  dexVolume: Point[]
}

export function flowSeries(inputs: FlowInputs): SeriesMap {
  const offshoreUsd = combine(inputs.okxBtcUsdt, inputs.coinbaseUsdtUsd, (btc, usdt) => btc * usdt)
  const premium = combine(inputs.coinbaseBtcUsd, offshoreUsd, (us, offshore) => (us / offshore - 1) * 100)
  const etfTotal = new Map<number, number>()
  for (const { time, value } of inputs.etfDollarVolumes.flat()) etfTotal.set(time, (etfTotal.get(time) ?? 0) + value)
  const etfVolume = [...etfTotal].sort(([a], [b]) => a - b).map(([time, value]) => ({ time, value }))
  return {
    coinbasePremium: sma(premium, 14),
    etfVolume: sma(etfVolume, 5),
    etfFlow5d: rollingSum(inputs.etfNetFlow, 5),
    cmeAssetManagers: inputs.cmeAssetManagers,
    cmeLeveraged: inputs.cmeLeveraged,
    cmeOpenInterest: inputs.cmeOpenInterest,
    stablecoinSupply: inputs.stablecoins,
    stablecoin30d: changePct(inputs.stablecoins, 30),
    ssr: ratio(inputs.marketCap, inputs.stablecoins),
    defiTvl30d: changePct(inputs.defiTvl, 30),
    dexMomentum: ratio(sma(inputs.dexVolume, 7), sma(inputs.dexVolume, 90)),
    ethBtc90d: changePct(ratio(inputs.ethPrice, inputs.price), 90),
  }
}

export interface MacroInputs {
  price: Point[]
  fedAssets: Point[]
  treasuryAccount: Point[]
  reverseRepo: Point[]
  realYield10y: Point[]
  yield2y: Point[]
  dollarIndex: Point[]
  highYieldSpread: Point[]
  financialConditions: Point[]
  m2: Point[]
  nasdaq: Point[]
  vix: Point[]
  curve: Point[]
  gold: Point[]
}

const SESSIONS_PER_13_WEEKS = 65

/** Fed assets and the Treasury account are published in millions, reverse repo in billions. */
export function netLiquidity(fedAssets: Point[], treasuryAccount: Point[], reverseRepo: Point[]): Point[] {
  const treasury = carryForward(treasuryAccount, fedAssets, 14)
  const repo = carryForward(reverseRepo, fedAssets, 14)
  return combine(combine(fedAssets, treasury, (assets, cash) => assets - cash), repo, (left, parked) => left / 1_000 - parked)
}

export function macroSeries(inputs: MacroInputs): SeriesMap {
  const dailyReturns = (points: Point[]) => changePct(points, 1)
  const priceOnNasdaqDays = combine(inputs.nasdaq, inputs.price, (_, spot) => spot)
  return {
    netLiquidity13w: changePct(netLiquidity(inputs.fedAssets, inputs.treasuryAccount, inputs.reverseRepo), 13),
    realYield13w: changeAbs(inputs.realYield10y, SESSIONS_PER_13_WEEKS),
    dxy13w: changePct(inputs.dollarIndex, SESSIONS_PER_13_WEEKS),
    us2y13w: changeAbs(inputs.yield2y, SESSIONS_PER_13_WEEKS),
    hyOas: inputs.highYieldSpread,
    nfci: inputs.financialConditions,
    m2Yoy: changePct(inputs.m2, 12),
    nasdaqTrend: ratio(inputs.nasdaq, sma(inputs.nasdaq, 200)),
    vixLevel: inputs.vix,
    curve2s10s: inputs.curve,
    nasdaqCorrelation: correlation(dailyReturns(priceOnNasdaqDays), dailyReturns(inputs.nasdaq), 60),
    btcGold90d: changePct(ratio(priceOnNasdaqDays, inputs.gold), SESSIONS_PER_13_WEEKS),
  }
}

export interface DerivativeInputs {
  marketCap: Point[]
  funding8hPct: Point[]
  openInterest: Point[]
  takerRatio: Point[]
  longShort: Point[]
}

export function derivativeSeries(inputs: DerivativeInputs): SeriesMap {
  return {
    funding7d: mapValues(sma(inputs.funding8hPct, 7), (rate) => rate * 3 * 365),
    oiOkx: inputs.openInterest,
    oi30d: changePct(inputs.openInterest, 30),
    oiToMcap: combine(inputs.openInterest, inputs.marketCap, (oi, cap) => (oi / cap) * 100),
    takerRatio7d: sma(inputs.takerRatio, 7),
    longShort: inputs.longShort,
  }
}

export function volatilitySeries(price: Point[], dvol: Point[]): SeriesMap {
  const realised = realizedVolatility(price, 30, 365)
  return { dvol, rv30: realised, vrp: combine(dvol, realised, (implied, actual) => implied - actual) }
}

export function sentimentSeries(price: Point[], fearGreed: Point[], wikipediaViews: Point[]): SeriesMap {
  const seen: number[] = []
  const profitableDays = price.map(({ time, value }) => {
    let low = 0
    let high = seen.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (seen[middle] < value) low = middle + 1
      else high = middle
    }
    seen.splice(low, 0, value)
    return { time, value: (low / seen.length) * 100 }
  })
  let peak = 0
  let peakTime = 0
  const daysSinceHigh = price.map(({ time, value }) => {
    if (value >= peak) {
      peak = value
      peakTime = time
    }
    return { time, value: (time - peakTime) / DAY_MS }
  })
  return {
    fearGreed,
    fearGreed30d: sma(fearGreed, 30),
    attention: ratio(sma(wikipediaViews, 7), sma(wikipediaViews, 365)),
    profitableDays,
    daysSinceHigh,
  }
}
