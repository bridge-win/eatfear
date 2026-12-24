export interface Point {
  time: number
  value: number
}

export interface LocalizedText {
  zh: string
  en: string
}

/**
 * What a high reading says about the asset.
 *   valuation: cheap (0) … expensive (100)
 *   tailwind:  headwind (0) … tailwind (100)
 *   stress:    calm (0) … crowded or stressed (100)
 *   context:   shown for reference, never scored
 */
export type MetricAxis = "valuation" | "tailwind" | "stress" | "context"

export type MetricUnit = "usd" | "usdCompact" | "btc" | "percent" | "ratio" | "score" | "number"

export interface MetricDefinition {
  id: string
  pillar: string
  axis: MetricAxis
  /** -1 when a low raw reading is the expensive / supportive / stressed side. */
  polarity: 1 | -1
  unit: MetricUnit
  digits: number
  name: LocalizedText
  /** What it measures and why it should matter. */
  principle: LocalizedText
  /** How to read it in practice, including when it misleads. */
  usage: LocalizedText
  formula: string
  source: string
  sourceUrl: string
  /** Commonly published extremes, drawn as reference lines and used by the cycle checklist. */
  reference?: { bottom?: number; top?: number }
  /** Log scale for level series that span orders of magnitude. */
  log?: boolean
}

export interface PillarDefinition {
  id: string
  name: LocalizedText
  question: LocalizedText
  horizon: LocalizedText
}

export interface MetricReading {
  id: string
  value: number
  time: number
  change30d: number | null
  /** 0-100 rank of the latest value inside its own trailing window; null when history is too short. */
  percentile: number | null
  /** Percentile oriented so that 100 always means "more" of the axis. */
  score: number | null
  /** Days of history behind the rank, capped at the board's window. */
  rankDays: number
  spark: Point[]
}

export interface PillarPayload {
  board: string
  pillar: string
  updatedAt: number
  readings: MetricReading[]
  /** Definitions whose upstream returned nothing usable; the UI lists them instead of hiding the gap. */
  missing: string[]
}
