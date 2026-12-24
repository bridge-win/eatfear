import { fetchJson } from "../../data-sources/_fetch.ts"
import { DAY_MS, cleanSeries, toDaily } from "../stats.ts"
import type { Point } from "../types.ts"

const COINBASE_MAX_CANDLES = 300

/** Daily closes at 00:00 UTC, fetched in fixed windows so finished pages stay cacheable. */
export async function fetchCoinbaseDaily(product: string, days: number): Promise<Point[]> {
  const pageMs = COINBASE_MAX_CANDLES * DAY_MS
  const now = Date.now()
  const firstPage = Math.floor((now - days * DAY_MS) / pageMs)
  const lastPage = Math.floor(now / pageMs)
  const pages = await Promise.all(
    Array.from({ length: lastPage - firstPage + 1 }, (_, index) => {
      const start = (firstPage + index) * pageMs
      const end = start + pageMs - DAY_MS
      const query = new URLSearchParams({
        granularity: "86400",
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
      })
      return fetchJson<number[][]>(`https://api.exchange.coinbase.com/products/${product}/candles?${query}`, {
        revalidate: end < now ? 604_800 : 900,
        timeoutMs: 12_000,
        headers: { "User-Agent": "eatfear" },
      })
    }),
  )
  return toDaily(pages.flatMap((page) => (page ?? []).map((row) => ({ time: row[0] * 1_000, value: row[4] }))))
}

const OKX_PAGE = 100

/** `1Dutc` closes at 00:00 UTC like Coinbase; OKX's plain `1D` bar closes at 16:00 UTC. */
export async function fetchOkxDailyUtc(instId: string, days: number): Promise<Point[]> {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(days / OKX_PAGE) }, (_, index) => {
      const after = today + DAY_MS - index * OKX_PAGE * DAY_MS
      return fetchJson<{ data?: string[][] }>(
        `https://www.okx.com/api/v5/market/history-candles?instId=${instId}&bar=1Dutc&limit=${OKX_PAGE}&after=${after}`,
        { revalidate: index === 0 ? 900 : 86_400, timeoutMs: 12_000 },
      )
    }),
  )
  return toDaily(pages.flatMap((page) => (page?.data ?? []).map((row) => ({ time: Number(row[0]), value: Number(row[4]) }))))
}

function dailyMean(rows: Point[]): Point[] {
  const byDay = new Map<number, number[]>()
  for (const { time, value } of cleanSeries(rows)) {
    const day = Math.floor(time / DAY_MS) * DAY_MS
    byDay.set(day, [...(byDay.get(day) ?? []), value])
  }
  return [...byDay].map(([time, values]) => ({ time, value: values.reduce((sum, value) => sum + value, 0) / values.length }))
}

/**
 * Perpetual funding as the daily average 8-hour rate in percent. Kraken returns its full hourly history in one keyless
 * call and serves US regions, where Binance and Bybit refuse requests; OKX covers the last three months if it fails.
 */
export async function fetchPerpFunding(): Promise<Point[]> {
  const kraken = await fetchJson<{ rates?: { timestamp: string; relativeFundingRate: number }[] }>(
    "https://futures.kraken.com/derivatives/api/v3/historical-funding-rates?symbol=PF_XBTUSD",
    // Larger than the 2 MB data-cache limit; the route's CDN cache absorbs repeat visits.
    { revalidate: 0, timeoutMs: 20_000 },
  )
  const hourly = (kraken?.rates ?? []).map((row) => ({ time: Date.parse(row.timestamp), value: row.relativeFundingRate * 8 * 100 }))
  if (hourly.length > 0) return dailyMean(hourly)

  const okx = await fetchJson<{ data?: { fundingTime: string; realizedRate: string }[] }>(
    "https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=400",
    { revalidate: 1_800, timeoutMs: 12_000 },
  )
  return dailyMean((okx?.data ?? []).map((row) => ({ time: Number(row.fundingTime), value: Number(row.realizedRate) * 100 })))
}

async function fetchOkxStat(path: string, params: Record<string, string>): Promise<string[][]> {
  const payload = await fetchJson<{ data?: string[][] }>(
    `https://www.okx.com/api/v5/rubik/stat/${path}?${new URLSearchParams({ period: "1D", ...params })}`,
    { revalidate: 1_800, timeoutMs: 12_000 },
  )
  return payload?.data ?? []
}

/** OKX publishes about 180 daily rows for these statistics; there is no deeper page to request. */
export async function fetchOkxPositioning(ccy: string): Promise<{ openInterest: Point[]; takerRatio: Point[]; longShort: Point[] }> {
  const [openInterest, taker, longShort] = await Promise.all([
    fetchOkxStat("contracts/open-interest-volume", { ccy }),
    fetchOkxStat("taker-volume", { ccy, instType: "CONTRACTS" }),
    fetchOkxStat("contracts/long-short-account-ratio", { ccy }),
  ])
  return {
    openInterest: toDaily(openInterest.map((row) => ({ time: Number(row[0]), value: Number(row[1]) }))),
    takerRatio: toDaily(taker.map((row) => ({ time: Number(row[0]), value: Number(row[2]) / Number(row[1]) }))),
    longShort: toDaily(longShort.map((row) => ({ time: Number(row[0]), value: Number(row[1]) }))),
  }
}
