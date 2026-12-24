import { DAY_MS, downsample, latestPercentile, trailingPercentile } from "./stats.ts"
import type { MetricAxis, MetricDefinition, MetricReading, PillarPayload, Point } from "./types.ts"

const SPARK_DAYS = 365
const SPARK_POINTS = 90
const DETAIL_POINTS = 1_500
/** Sources that publish only a few months still get a rank, labelled with the window it covers. */
const SHORT_RANK_DAYS = 60

export function orient(percentile: number | null, definition: MetricDefinition): number | null {
  if (percentile === null || definition.axis === "context") return null
  return definition.polarity === 1 ? percentile : 100 - percentile
}

export function toReading(definition: MetricDefinition, points: Point[], windowDays: number): MetricReading | null {
  const latest = points.at(-1)
  if (!latest) return null
  const monthAgo = points.findLast((point) => point.time <= latest.time - 30 * DAY_MS)
  const spanDays = Math.round((latest.time - points[0].time) / DAY_MS)
  const percentile = latestPercentile(points, windowDays, SHORT_RANK_DAYS)
  return {
    id: definition.id,
    value: latest.value,
    time: latest.time,
    change30d: monthAgo ? latest.value - monthAgo.value : null,
    percentile,
    score: orient(percentile, definition),
    rankDays: Math.min(spanDays, windowDays),
    spark: downsample(points.filter((point) => point.time >= latest.time - SPARK_DAYS * DAY_MS), SPARK_POINTS),
  }
}

export function buildPillarPayload(
  board: string,
  pillar: string,
  definitions: MetricDefinition[],
  series: Record<string, Point[]>,
  windowDays: number,
): PillarPayload {
  const readings = definitions.map((definition) => toReading(definition, series[definition.id] ?? [], windowDays))
  return {
    board,
    pillar,
    updatedAt: Date.now(),
    readings: readings.filter((reading) => reading !== null),
    missing: definitions.filter((_, index) => readings[index] === null).map((definition) => definition.id),
  }
}

export interface MetricHistory {
  id: string
  points: Point[]
  percentiles: Point[]
}

export function buildMetricHistory(id: string, points: Point[], days: number | null, windowDays: number): MetricHistory {
  const cutoff = days === null ? Number.NEGATIVE_INFINITY : Date.now() - days * DAY_MS
  const visible = (series: Point[]) => downsample(series.filter((point) => point.time >= cutoff), DETAIL_POINTS)
  return {
    id,
    points: visible(points),
    percentiles: visible(trailingPercentile(points, windowDays, SHORT_RANK_DAYS)),
  }
}

/** The axis most of a pillar's scored metrics share; cheapness and support are never averaged together. */
export function pillarAxis(definitions: MetricDefinition[]): MetricAxis {
  const counts = new Map<MetricAxis, number>()
  for (const { axis } of definitions) if (axis !== "context") counts.set(axis, (counts.get(axis) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "context"
}

/** Equal weight across metrics on the pillar's axis; context metrics, snapshots and short histories have no score. */
export function pillarScore(definitions: MetricDefinition[], readings: MetricReading[]): number | null {
  const axis = pillarAxis(definitions)
  const counted = new Set(definitions.filter((definition) => definition.axis === axis).map((definition) => definition.id))
  const scores = readings.flatMap((reading) => (reading.score === null || !counted.has(reading.id) ? [] : [reading.score]))
  return scores.length === 0 ? null : scores.reduce((sum, score) => sum + score, 0) / scores.length
}
