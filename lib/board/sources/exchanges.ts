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

const BITMEX_PAGE = 500
const FUNDINGS_PER_DAY = 3

/** Perpetual funding since 2016 without a key. Returned as the daily average 8-hour rate in percent. */
export async function fetchBitmexFunding(days: number, symbol = "XBTUSD"): Promise<Point[]> {
  const pageDays = Math.floor(BITMEX_PAGE / FUNDINGS_PER_DAY)
  const pageMs = pageDays * DAY_MS
  const now = Date.now()
  const firstPage = Math.floor((now - days * DAY_MS) / pageMs)
  const lastPage = Math.floor(now / pageMs)
  const pages = await Promise.all(
    Array.from({ length: lastPage - firstPage + 1 }, (_, index) => {
      const start = (firstPage + index) * pageMs
      const end = start + pageMs - 1
      const query = new URLSearchParams({
        symbol,
        count: String(BITMEX_PAGE),
        startTime: new Date(start).toISOString(),
        endTime: new Date(end).toISOString(),
      })
      return fetchJson<{ timestamp: string; fundingRate: number }[]>(`https://www.bitmex.com/api/v1/funding?${query}`, {
        revalidate: end < now ? 604_800 : 1_800,
        timeoutMs: 12_000,
      })
    }),
  )
  const byDay = new Map<number, number[]>()
  for (const row of pages.flatMap((page) => page ?? [])) {
    const day = Math.floor(Date.parse(row.timestamp) / DAY_MS) * DAY_MS
    byDay.set(day, [...(byDay.get(day) ?? []), row.fundingRate * 100])
  }
  return cleanSeries([...byDay].map(([time, rates]) => ({ time, value: rates.reduce((sum, rate) => sum + rate, 0) / rates.length })))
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
