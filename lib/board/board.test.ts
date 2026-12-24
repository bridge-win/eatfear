import assert from "node:assert/strict"
import test from "node:test"

import { buildMetricHistory, buildPillarPayload, pillarScore, toReading } from "./build.ts"
import { netLiquidity, valuationSeries } from "./crypto/series.ts"
import { MARKET_RECIPES } from "./market/recipes.ts"
import { buildRegimeHistory, classifyRegime, measureOutcomes, summarizeEvidence } from "./regime.ts"
import { BOARDS, metricsOf, type BoardId } from "./registry.ts"
import { summarizeOptions, type OptionQuote } from "./sources/deribit.ts"
import { DAY_MS, carryForward, changePct, downsample, expandingPowerLaw, rsi, sma, trailingPercentile, zScore } from "./stats.ts"
import type { MetricDefinition, Point } from "./types.ts"

const START = Date.UTC(2015, 0, 1)
const daily = (values: number[]): Point[] => values.map((value, index) => ({ time: START + index * DAY_MS, value }))
/** Deterministic wave on a rising trend, long enough for a four-year rank. */
const wave = (length: number) => daily(Array.from({ length }, (_, index) => 100 + index / 10 + 40 * Math.sin(index / 90)))

test("every metric has a pillar, bilingual copy, a source link and a loader", () => {
  for (const board of Object.keys(BOARDS) as BoardId[]) {
    const { pillars, metrics } = BOARDS[board]
    assert.equal(new Set(metrics.map((metric) => metric.id)).size, metrics.length, `${board} has duplicate ids`)
    for (const pillar of pillars) assert.ok(metricsOf(board, pillar.id).length >= 4, `${board}/${pillar.id} is too thin`)
    for (const metric of metrics) {
      assert.ok(pillars.some((pillar) => pillar.id === metric.pillar), metric.id)
      for (const copy of [metric.name, metric.principle, metric.usage]) assert.ok(copy.zh && copy.en, metric.id)
      assert.match(metric.sourceUrl, /^https:\/\//)
      if (board !== "crypto") assert.equal(typeof MARKET_RECIPES[metric.id], "function", metric.id)
    }
  }
})

test("ranks and fits never use later data", () => {
  const full = wave(2_500)
  const known = full.slice(0, 2_000)
  assert.deepEqual(trailingPercentile(known).at(-1), trailingPercentile(full).find((point) => point.time === known.at(-1)!.time))
  assert.deepEqual(
    expandingPowerLaw(known, START - DAY_MS).at(-1),
    expandingPowerLaw(full, START - DAY_MS).find((point) => point.time === known.at(-1)!.time),
  )
})

test("a record high ranks 100 and a record low ranks 0", () => {
  const rising = daily(Array.from({ length: 500 }, (_, index) => index))
  assert.equal(trailingPercentile(rising).at(-1)?.value, 100)
  assert.equal(trailingPercentile(daily(rising.map((point) => -point.value))).at(-1)?.value, 0)
})

test("rolling helpers match hand-computed values", () => {
  assert.deepEqual(sma(daily([1, 2, 3, 4]), 2).map((point) => point.value), [1.5, 2.5, 3.5])
  assert.deepEqual(changePct(daily([100, 110, 121]), 1).map((point) => Math.round(point.value)), [10, 10])
  assert.equal(zScore(daily([1, 1, 4]), 3)[0].value.toFixed(3), "1.414")
  assert.equal(rsi(daily([1, 2, 3, 4]), 3).at(-1)?.value, 100)
  assert.deepEqual(downsample([1, 2, 3, 4, 5], 3), [1, 3, 5])
})

test("slow series are carried forward but not past their maximum age", () => {
  const slow = [{ time: START, value: 7 }]
  assert.deepEqual(carryForward(slow, daily([0, 0, 0, 0]), 2).map((point) => point.value), [7, 7, 7])
})

test("net liquidity reconciles millions and billions", () => {
  const at = (value: number) => [{ time: START, value }]
  assert.equal(netLiquidity(at(7_000_000), at(800_000), at(200))[0].value, 6_000)
})

test("valuation identities hold", () => {
  const price = wave(1_600)
  const mvrv = price.map((point) => ({ ...point, value: 2 }))
  const series = valuationSeries({ price, marketCap: price, mvrv }, price)
  assert.equal(series.nupl.at(-1)?.value, 0.5)
  assert.ok(series.drawdown.every((point) => point.value <= 0))
})

test("low-is-supportive metrics flip their score and context metrics have none", () => {
  const points = daily(Array.from({ length: 500 }, (_, index) => index))
  const base = BOARDS.crypto.metrics[0]
  const reading = (overrides: Partial<MetricDefinition>) => toReading({ ...base, ...overrides }, points, 1_460)
  assert.equal(reading({ polarity: 1 })?.score, 100)
  assert.equal(reading({ polarity: -1 })?.score, 0)
  assert.equal(reading({ axis: "context" })?.score, null)

  const cheapness = { ...base, id: "a" }
  const inverse = { ...base, id: "b", polarity: -1 as const }
  const support = { ...base, id: "c", axis: "tailwind" as const }
  const definitions = [cheapness, inverse, support]
  const readings = definitions.map((definition) => toReading(definition, points, 1_460)!)
  assert.equal(pillarScore(definitions, readings), 50, "metrics on another axis must not move the pillar score")
})

test("missing upstreams are reported instead of dropped", () => {
  const payload = buildPillarPayload("crypto", "valuation", metricsOf("crypto", "valuation"), { mvrv: wave(500) }, 1_460)
  assert.deepEqual(payload.readings.map((reading) => reading.id), ["mvrv"])
  assert.ok(payload.missing.includes("nupl"))
})

test("metric history honours the requested range", () => {
  const recent = Array.from({ length: 800 }, (_, index) => ({ time: Date.now() - (799 - index) * DAY_MS, value: index }))
  const history = buildMetricHistory("mvrv", recent, 365, 1_460)
  assert.ok(history.points.length >= 364 && history.points.length <= 366)
  assert.equal(buildMetricHistory("mvrv", recent, null, 1_460).points.length, 800)
})

test("regimes split at 50 on both axes", () => {
  assert.equal(classifyRegime(20, 80), "cheap_tailwind")
  assert.equal(classifyRegime(20, 20), "cheap_headwind")
  assert.equal(classifyRegime(80, 80), "rich_tailwind")
  assert.equal(classifyRegime(80, 20), "rich_headwind")
})

test("evidence counts separate visits and measures drawdown on the way", () => {
  const prices = daily([100, 50, 200, ...Array.from({ length: 400 }, () => 200)])
  const outcome = measureOutcomes([{ time: START }], prices)[0]
  assert.equal(outcome.medianReturn, 100)
  assert.equal(outcome.medianDrawdown, -50)

  const visit = (day: number) => ({ time: START + day * DAY_MS, valuation: 10, tailwind: 90, regime: "cheap_tailwind" as const })
  const [cheap] = summarizeEvidence([visit(0), visit(1), visit(5), visit(100)], prices)
  assert.equal(cheap.days, 4)
  assert.equal(cheap.episodes, 2)
})

test("a day enters the regime history only when every input is present", () => {
  const long = { id: "a", polarity: 1 as const, points: wave(1_000) }
  const short = { id: "b", polarity: 1 as const, points: wave(1_000).slice(500) }
  const history = buildRegimeHistory([long, short], [long])
  assert.ok(history[0].time >= short.points[0].time + 365 * DAY_MS)
})

test("option surface recovers a known skew, term slope and put/call ratio", () => {
  const now = START
  const chain = (days: number, atm: number): OptionQuote[] =>
    Array.from({ length: 41 }, (_, index) => 60 + index * 2).flatMap((strike) =>
      (["C", "P"] as const).map((type) => ({
        expiry: now + days * DAY_MS,
        strike,
        type,
        iv: atm + (100 - strike) * 0.2,
        forward: 100,
        openInterest: type === "C" ? 2 : 1,
      })),
    )
  const surface = summarizeOptions([...chain(7, 70), ...chain(30, 60), ...chain(90, 50)], now)
  assert.equal(surface.termSlope?.toFixed(1), "20.0")
  assert.equal(surface.putCallOi, 0.5)
  assert.ok(surface.skew25! > 3 && surface.skew25! < 8)
  assert.ok(Math.abs(surface.maxPainGap!) <= 40)
})
