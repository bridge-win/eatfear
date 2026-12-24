import { fetchJson } from "../../data-sources/_fetch.ts"
import { toDaily } from "../stats.ts"
import type { Point } from "../types.ts"

interface ChartPayload {
  chart?: {
    result?: {
      timestamp?: number[]
      indicators?: { quote?: { close?: (number | null)[]; volume?: (number | null)[] }[]; adjclose?: { adjclose?: (number | null)[] }[] }
    }[]
  }
}

export interface DailyBars {
  close: Point[]
  /** Dividend- and split-adjusted; use for returns and ratios. */
  adjusted: Point[]
  dollarVolume: Point[]
}

const EMPTY: DailyBars = { close: [], adjusted: [], dollarVolume: [] }

export async function fetchYahooDaily(symbol: string, range = "10y"): Promise<DailyBars> {
  const payload = await fetchJson<ChartPayload>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`,
    { revalidate: 1_800, timeoutMs: 12_000, headers: { "User-Agent": "Mozilla/5.0" } },
  )
  const result = payload?.chart?.result?.[0]
  const times = result?.timestamp
  if (!times) return EMPTY
  const quote = result.indicators?.quote?.[0]
  const adjusted = result.indicators?.adjclose?.[0]?.adjclose ?? quote?.close ?? []
  const pick = (read: (index: number) => number | null | undefined): Point[] =>
    toDaily(times.flatMap((time, index) => {
      const value = read(index)
      return value === null || value === undefined ? [] : [{ time: time * 1_000, value }]
    }))
  return {
    close: pick((index) => quote?.close?.[index]),
    adjusted: pick((index) => adjusted[index]),
    dollarVolume: pick((index) => {
      const close = quote?.close?.[index]
      const volume = quote?.volume?.[index]
      return close && volume ? close * volume : null
    }),
  }
}
