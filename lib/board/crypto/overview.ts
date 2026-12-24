import {
  buildRegimeHistory, measureOutcomes, summarizeEvidence, type HorizonOutcome, type RegimeEvidence, type RegimePoint,
} from "../regime.ts"
import { downsample, expandingPowerLaw, sma } from "../stats.ts"
import type { LocalizedText, Point } from "../types.ts"
import { BITCOIN_GENESIS_MS, coreSeries, type ChainInputs, type SeriesMap } from "./series.ts"

export interface PriceLevel {
  id: string
  name: LocalizedText
  value: number
}

export interface CryptoOverview {
  updatedAt: number
  asOf: number
  price: number
  current: RegimePoint
  /** Outcomes from every day in the sample, the yardstick each regime has to beat. */
  baseline: HorizonOutcome[]
  evidence: RegimeEvidence[]
  history: (RegimePoint & { price: number })[]
  levels: PriceLevel[]
}

const HISTORY_POINTS = 700

const asCoreInputs = (series: SeriesMap) =>
  Object.entries(series).map(([id, points]) => ({ id, polarity: 1 as const, points }))

export function buildCryptoOverview(
  chain: ChainInputs & { issuanceUsd: Point[]; activeAddresses: Point[] },
): CryptoOverview | null {
  const { price, mvrv } = chain
  const core = coreSeries(chain)
  const history = buildRegimeHistory(asCoreInputs(core.valuation), asCoreInputs(core.tailwind))
  const current = history.at(-1)
  const latest = price.at(-1)
  const cost = mvrv.at(-1)
  if (!current || !latest || !cost) return null

  const priceByTime = new Map(price.map((point) => [point.time, point.value]))
  const latestAverage = (days: number) => sma(price, days).at(-1)?.value
  const levels: [string, LocalizedText, number | undefined][] = [
    ["high", { zh: "历史最高收盘", en: "Highest close" }, price.reduce((peak, point) => Math.max(peak, point.value), 0)],
    ["ma20w", { zh: "20 周均线", en: "20-week average" }, latestAverage(140)],
    ["ma200d", { zh: "200 日均线", en: "200-day average" }, latestAverage(200)],
    ["ma2y", { zh: "两年均线", en: "2-year average" }, latestAverage(730)],
    ["ma200w", { zh: "200 周均线", en: "200-week average" }, latestAverage(1_400)],
    ["realized", { zh: "全网平均成本（已实现价格）", en: "Average holder cost (realized price)" }, latest.value / cost.value],
    ["powerLaw", { zh: "幂律拟合值", en: "Power-law fit" }, expandingPowerLaw(price, BITCOIN_GENESIS_MS).at(-1)?.value],
  ]

  return {
    updatedAt: Date.now(),
    asOf: current.time,
    price: latest.value,
    current,
    baseline: measureOutcomes(history, price),
    evidence: summarizeEvidence(history, price),
    history: downsample(history, HISTORY_POINTS).flatMap((point) => {
      const spot = priceByTime.get(point.time)
      return spot === undefined ? [] : [{ ...point, price: spot }]
    }),
    levels: levels.flatMap(([id, name, value]) => (value === undefined ? [] : [{ id, name, value }])),
  }
}
