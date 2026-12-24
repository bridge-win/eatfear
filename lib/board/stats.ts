import type { Point } from "./types.ts"

export const DAY_MS = 86_400_000

/** Four years: one halving cycle, so ranks adapt as each cycle's extremes shrink. */
export const HALVING_CYCLE_DAYS = 1_460
export const MIN_RANK_DAYS = 365
const MIN_RANK_POINTS = 16

export function cleanSeries(points: Point[]): Point[] {
  return points
    .filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value))
    .sort((a, b) => a.time - b.time)
}

/** One value per UTC day (last wins) so sources with different clocks can be joined. */
export function toDaily(points: Point[]): Point[] {
  const byDay = new Map<number, number>()
  for (const point of cleanSeries(points)) byDay.set(Math.floor(point.time / DAY_MS) * DAY_MS, point.value)
  return [...byDay].map(([time, value]) => ({ time, value }))
}

export function mapValues(points: Point[], transform: (value: number, index: number) => number): Point[] {
  return cleanSeries(points.map((point, index) => ({ time: point.time, value: transform(point.value, index) })))
}

export function sma(points: Point[], length: number): Point[] {
  const out: Point[] = []
  let sum = 0
  for (let index = 0; index < points.length; index += 1) {
    sum += points[index].value
    if (index >= length) sum -= points[index - length].value
    if (index >= length - 1) out.push({ time: points[index].time, value: sum / length })
  }
  return out
}

export function rollingSum(points: Point[], length: number): Point[] {
  return mapValues(sma(points, length), (value) => value * length)
}

export function ema(points: Point[], length: number): Point[] {
  const alpha = 2 / (length + 1)
  let previous: number | null = null
  return points
    .map((point) => {
      previous = previous === null ? point.value : alpha * point.value + (1 - alpha) * previous
      return { time: point.time, value: previous }
    })
    .slice(length - 1)
}

export function changePct(points: Point[], lag: number): Point[] {
  return points.slice(lag).flatMap((point, index) => {
    const base = points[index].value
    return base === 0 ? [] : [{ time: point.time, value: (point.value / base - 1) * 100 }]
  })
}

export function changeAbs(points: Point[], lag: number): Point[] {
  return points.slice(lag).map((point, index) => ({ time: point.time, value: point.value - points[index].value }))
}

/** Joins two series on exact timestamps. */
export function combine(a: Point[], b: Point[], fn: (a: number, b: number) => number): Point[] {
  const right = new Map(b.map((point) => [point.time, point.value]))
  return cleanSeries(
    a.flatMap((point) => {
      const other = right.get(point.time)
      return other === undefined ? [] : [{ time: point.time, value: fn(point.value, other) }]
    }),
  )
}

export const ratio = (a: Point[], b: Point[]): Point[] => combine(a, b, (x, y) => x / y)

/** Carries the last known value of a slower series onto a faster series' dates, never looking ahead. */
export function carryForward(points: Point[], onto: Point[], maxAgeDays: number): Point[] {
  const source = cleanSeries(points)
  const out: Point[] = []
  let cursor = -1
  for (const { time } of onto) {
    while (cursor + 1 < source.length && source[cursor + 1].time <= time) cursor += 1
    if (cursor >= 0 && time - source[cursor].time <= maxAgeDays * DAY_MS) out.push({ time, value: source[cursor].value })
  }
  return out
}

function rollingMoments(points: Point[], length: number): { time: number; value: number; mean: number; deviation: number }[] {
  const out: { time: number; value: number; mean: number; deviation: number }[] = []
  let sum = 0
  let sumSquares = 0
  points.forEach((point, index) => {
    sum += point.value
    sumSquares += point.value ** 2
    if (index >= length) {
      sum -= points[index - length].value
      sumSquares -= points[index - length].value ** 2
    }
    if (index < length - 1) return
    const mean = sum / length
    out.push({ ...point, mean, deviation: Math.sqrt(Math.max(0, sumSquares / length - mean ** 2)) })
  })
  return out
}

export function zScore(points: Point[], length: number): Point[] {
  return rollingMoments(points, length).flatMap(({ time, value, mean, deviation }) =>
    deviation > 0 ? [{ time, value: (value - mean) / deviation }] : [],
  )
}

export function realizedVolatility(prices: Point[], length: number, periodsPerYear: number): Point[] {
  const returns = prices.slice(1).map((point, index) => ({ time: point.time, value: Math.log(point.value / prices[index].value) }))
  return rollingMoments(returns, length).map(({ time, deviation }) => ({
    time,
    value: deviation * Math.sqrt(periodsPerYear) * 100,
  }))
}

export function drawdown(prices: Point[]): Point[] {
  let peak = 0
  return prices.map((point) => {
    peak = Math.max(peak, point.value)
    return { time: point.time, value: (point.value / peak - 1) * 100 }
  })
}

/** Wilder RSI. */
export function rsi(points: Point[], length = 14): Point[] {
  const out: Point[] = []
  let gain = 0
  let loss = 0
  for (let index = 1; index < points.length; index += 1) {
    const change = points[index].value - points[index - 1].value
    const up = Math.max(0, change)
    const down = Math.max(0, -change)
    if (index <= length) {
      gain += up / length
      loss += down / length
    } else {
      gain = (gain * (length - 1) + up) / length
      loss = (loss * (length - 1) + down) / length
    }
    if (index >= length) out.push({ time: points[index].time, value: gain + loss === 0 ? 50 : (100 * gain) / (gain + loss) })
  }
  return out
}

/** Last value of each ISO week, stamped with the day it was observed so nothing is known early. */
export function toWeekly(points: Point[]): Point[] {
  const byWeek = new Map<number, Point>()
  const MONDAY_OFFSET = 3
  for (const point of points) byWeek.set(Math.floor((point.time / DAY_MS + MONDAY_OFFSET) / 7), point)
  return [...byWeek.values()]
}

export function rangePosition(points: Point[], length: number): Point[] {
  return points.slice(length - 1).flatMap((point, index) => {
    const window = points.slice(index, index + length).map((entry) => entry.value)
    const low = Math.min(...window)
    const high = Math.max(...window)
    return high === low ? [] : [{ time: point.time, value: ((point.value - low) / (high - low)) * 100 }]
  })
}

export function correlation(a: Point[], b: Point[], length: number): Point[] {
  const right = new Map(b.map((point) => [point.time, point.value]))
  const rows = a.flatMap((point) => {
    const other = right.get(point.time)
    return other === undefined ? [] : [{ time: point.time, x: point.value, y: other }]
  })
  return rows.slice(length - 1).flatMap((row, index) => {
    const window = rows.slice(index, index + length)
    const meanX = window.reduce((sum, entry) => sum + entry.x, 0) / length
    const meanY = window.reduce((sum, entry) => sum + entry.y, 0) / length
    let xy = 0
    let xx = 0
    let yy = 0
    for (const entry of window) {
      xy += (entry.x - meanX) * (entry.y - meanY)
      xx += (entry.x - meanX) ** 2
      yy += (entry.y - meanY) ** 2
    }
    return xx === 0 || yy === 0 ? [] : [{ time: row.time, value: xy / Math.sqrt(xx * yy) }]
  })
}

/**
 * log(price) = a + b·log(days since genesis), refitted every day on past data only.
 * A single full-sample fit would leak the future into every historical reading.
 */
export function expandingPowerLaw(prices: Point[], genesisMs: number, minPoints = 730): Point[] {
  let n = 0
  let sumX = 0
  let sumY = 0
  let sumXY = 0
  let sumXX = 0
  const out: Point[] = []
  for (const { time, value } of prices) {
    const x = Math.log((time - genesisMs) / DAY_MS)
    const y = Math.log(value)
    n += 1
    sumX += x
    sumY += y
    sumXY += x * y
    sumXX += x * x
    if (n < minPoints) continue
    const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX ** 2)
    out.push({ time, value: Math.exp((sumY - slope * sumX) / n + slope * x) })
  }
  return out
}

/** Share of the trailing window at or below each value, using only data known on that date. */
export function trailingPercentile(points: Point[], windowDays = HALVING_CYCLE_DAYS, minDays = MIN_RANK_DAYS): Point[] {
  const out: Point[] = []
  let start = 0
  for (let index = 0; index < points.length; index += 1) {
    const { time, value } = points[index]
    while (points[start].time < time - windowDays * DAY_MS) start += 1
    if (time - points[start].time < minDays * DAY_MS || index - start < MIN_RANK_POINTS) continue
    let below = 0
    let equal = 0
    for (let cursor = start; cursor <= index; cursor += 1) {
      if (points[cursor].value < value) below += 1
      else if (points[cursor].value === value) equal += 1
    }
    out.push({ time, value: ((below + (equal - 1) / 2) / (index - start)) * 100 })
  }
  return out
}

export function latestPercentile(points: Point[], windowDays = HALVING_CYCLE_DAYS, minDays = MIN_RANK_DAYS): number | null {
  const last = points.at(-1)
  if (!last) return null
  const window = points.filter((point) => point.time >= last.time - windowDays * DAY_MS)
  return trailingPercentile(window, windowDays, minDays).at(-1)?.value ?? null
}

/** Keeps the first and last points and thins the rest evenly. */
export function downsample<T>(points: T[], maxPoints: number): T[] {
  if (points.length <= maxPoints) return points
  const step = (points.length - 1) / (maxPoints - 1)
  return Array.from({ length: maxPoints }, (_, index) => points[Math.round(index * step)])
}
