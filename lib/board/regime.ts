import { mean, median } from "simple-statistics"

import { DAY_MS, trailingPercentile } from "./stats.ts"
import type { Point } from "./types.ts"

export type RegimeId = "cheap_tailwind" | "cheap_headwind" | "rich_tailwind" | "rich_headwind"

export interface RegimePoint {
  time: number
  valuation: number
  tailwind: number
  regime: RegimeId
}

export interface CoreInput {
  id: string
  polarity: 1 | -1
  points: Point[]
}

export interface HorizonOutcome {
  days: number
  samples: number
  medianReturn: number
  hitRate: number
  /** Median of the worst close reached on the way, relative to entry. */
  medianDrawdown: number
}

export interface RegimeEvidence {
  regime: RegimeId
  days: number
  /** Separate visits to the regime; overlapping days are not independent evidence. */
  episodes: number
  horizons: HorizonOutcome[]
}

export const EVIDENCE_HORIZONS = [30, 90, 365] as const

export function classifyRegime(valuation: number, tailwind: number): RegimeId {
  if (valuation < 50) return tailwind >= 50 ? "cheap_tailwind" : "cheap_headwind"
  return tailwind >= 50 ? "rich_tailwind" : "rich_headwind"
}

/** Equal-weight mean of oriented trailing percentiles; a day counts only when every input is present. */
export function axisScore(inputs: CoreInput[]): Point[] {
  const ranked = inputs.map(({ points, polarity }) =>
    new Map(trailingPercentile(points).map(({ time, value }) => [time, polarity === 1 ? value : 100 - value])),
  )
  const [first, ...rest] = ranked
  if (!first) return []
  return [...first].flatMap(([time, value]) => {
    const others = rest.map((series) => series.get(time))
    return others.some((other) => other === undefined) ? [] : [{ time, value: mean([value, ...(others as number[])]) }]
  })
}

export function buildRegimeHistory(valuation: CoreInput[], tailwind: CoreInput[]): RegimePoint[] {
  const tailwindByTime = new Map(axisScore(tailwind).map((point) => [point.time, point.value]))
  return axisScore(valuation).flatMap(({ time, value }) => {
    const support = tailwindByTime.get(time)
    return support === undefined
      ? []
      : [{ time, valuation: value, tailwind: support, regime: classifyRegime(value, support) }]
  })
}

/** Gaps shorter than this are treated as the same visit so daily flicker does not inflate the sample. */
const EPISODE_GAP_DAYS = 30

/** Forward outcomes from every given date, using daily closes. */
export function measureOutcomes(dates: { time: number }[], prices: Point[]): HorizonOutcome[] {
  const priceByTime = new Map(prices.map((point) => [point.time, point.value]))
  return EVIDENCE_HORIZONS.map((days) => {
    const outcomes = dates.flatMap(({ time }) => {
      const entry = priceByTime.get(time)
      const exit = priceByTime.get(time + days * DAY_MS)
      if (!entry || !exit) return []
      let low = entry
      for (let step = 1; step <= days; step += 1) low = Math.min(low, priceByTime.get(time + step * DAY_MS) ?? low)
      return [{ change: (exit / entry - 1) * 100, worst: (low / entry - 1) * 100 }]
    })
    if (outcomes.length === 0) return { days, samples: 0, medianReturn: 0, hitRate: 0, medianDrawdown: 0 }
    return {
      days,
      samples: outcomes.length,
      medianReturn: median(outcomes.map((outcome) => outcome.change)),
      hitRate: (outcomes.filter((outcome) => outcome.change > 0).length / outcomes.length) * 100,
      medianDrawdown: median(outcomes.map((outcome) => outcome.worst)),
    }
  })
}

export function summarizeEvidence(history: RegimePoint[], prices: Point[]): RegimeEvidence[] {
  const regimes: RegimeId[] = ["cheap_tailwind", "cheap_headwind", "rich_tailwind", "rich_headwind"]
  return regimes.map((regime) => {
    const visits = history.filter((point) => point.regime === regime)
    return {
      regime,
      days: visits.length,
      episodes: visits.filter(
        (point, index) => index === 0 || point.time - visits[index - 1].time > EPISODE_GAP_DAYS * DAY_MS,
      ).length,
      horizons: measureOutcomes(visits, prices),
    }
  })
}
