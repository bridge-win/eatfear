import { errorFunction } from "simple-statistics"

import { fetchJson } from "../../data-sources/_fetch.ts"
import { DAY_MS, toDaily } from "../stats.ts"
import type { Point } from "../types.ts"

const BASE = "https://www.deribit.com/api/v2/public"
const DVOL_LAUNCH_MS = Date.UTC(2021, 2, 24)
const DVOL_MAX_POINTS = 1_000

export async function fetchDvol(currency = "BTC"): Promise<Point[]> {
  const pageMs = DVOL_MAX_POINTS * DAY_MS
  const now = Date.now()
  const starts: number[] = []
  for (let start = DVOL_LAUNCH_MS; start < now; start += pageMs) starts.push(start)
  const pages = await Promise.all(
    starts.map((start) => {
      const end = Math.min(start + pageMs - DAY_MS, Math.ceil(now / DAY_MS) * DAY_MS)
      return fetchJson<{ result?: { data?: number[][] } }>(
        `${BASE}/get_volatility_index_data?currency=${currency}&start_timestamp=${start}&end_timestamp=${end}&resolution=1D`,
        { revalidate: end < now ? 604_800 : 900, timeoutMs: 12_000 },
      )
    }),
  )
  return toDaily(pages.flatMap((page) => (page?.result?.data ?? []).map((row) => ({ time: row[0], value: row[4] }))))
}

export interface OptionQuote {
  expiry: number
  strike: number
  type: "C" | "P"
  iv: number
  forward: number
  openInterest: number
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]

/** Deribit contracts expire at 08:00 UTC. */
function parseExpiry(code: string): number | null {
  const match = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(code)
  const month = match ? MONTHS.indexOf(match[2]) : -1
  return match && month >= 0 ? Date.UTC(2000 + Number(match[3]), month, Number(match[1]), 8) : null
}

interface BookSummary {
  instrument_name: string
  open_interest: number
  mark_iv?: number
  mark_price?: number
  underlying_price?: number | null
  estimated_delivery_price?: number | null
}

const fetchBook = (currency: string, kind: "option" | "future") =>
  fetchJson<{ result?: BookSummary[] }>(`${BASE}/get_book_summary_by_currency?currency=${currency}&kind=${kind}`, {
    revalidate: 600,
    timeoutMs: 12_000,
  }).then((payload) => payload?.result ?? [])

export async function fetchOptionQuotes(currency = "BTC"): Promise<OptionQuote[]> {
  return (await fetchBook(currency, "option")).flatMap((row) => {
    const [, expiryCode, strike, type] = row.instrument_name.split("-")
    const expiry = parseExpiry(expiryCode ?? "")
    if (!expiry || !row.mark_iv || !row.underlying_price || (type !== "C" && type !== "P")) return []
    return [{
      expiry,
      strike: Number(strike),
      type,
      iv: row.mark_iv,
      forward: row.underlying_price,
      openInterest: row.open_interest,
    } satisfies OptionQuote]
  })
}

/** Annualised premium of the dated future closest to `targetDays` over the index, in percent. */
export async function fetchFuturesBasis(currency = "BTC", targetDays = 90): Promise<number | null> {
  const now = Date.now()
  const candidates = (await fetchBook(currency, "future")).flatMap((row) => {
    const expiry = parseExpiry(row.instrument_name.split("-")[1] ?? "")
    const spot = row.estimated_delivery_price
    if (!expiry || !spot || !row.mark_price) return []
    const days = (expiry - now) / DAY_MS
    return days < 7 ? [] : [{ days, basis: (row.mark_price / spot - 1) * (365 / days) * 100 }]
  })
  return candidates.sort((a, b) => Math.abs(a.days - targetDays) - Math.abs(b.days - targetDays))[0]?.basis ?? null
}

const normalCdf = (x: number) => 0.5 * (1 + errorFunction(x / Math.SQRT2))

function callDelta(quote: OptionQuote, now: number): number {
  const years = (quote.expiry - now) / (365 * DAY_MS)
  const sigma = quote.iv / 100
  return normalCdf((Math.log(quote.forward / quote.strike) + 0.5 * sigma ** 2 * years) / (sigma * Math.sqrt(years)))
}

function interpolate(rows: { x: number; y: number }[], target: number): number | null {
  const sorted = [...rows].sort((a, b) => a.x - b.x)
  const upper = sorted.findIndex((row) => row.x >= target)
  if (upper <= 0) return null
  const [a, b] = [sorted[upper - 1], sorted[upper]]
  return a.y + ((b.y - a.y) * (target - a.x)) / (b.x - a.x)
}

export interface OptionSurface {
  /** 25-delta put IV minus 25-delta call IV, about 30 days out, in volatility points. */
  skew25: number | null
  /** About 7-day minus about 90-day at-the-money IV; positive means the curve is inverted. */
  termSlope: number | null
  putCallOi: number | null
  /** Distance from the forward to max pain for the largest expiry inside 45 days, in percent. */
  maxPainGap: number | null
}

export function summarizeOptions(quotes: OptionQuote[], now: number): OptionSurface {
  const live = quotes.filter((quote) => quote.expiry - now > DAY_MS)
  const expiries = [...new Set(live.map((quote) => quote.expiry))]
  const nearest = (days: number) =>
    expiries.toSorted((a, b) => Math.abs(a - now - days * DAY_MS) - Math.abs(b - now - days * DAY_MS))[0]
  const slice = (expiry: number, type: "C" | "P") => live.filter((quote) => quote.expiry === expiry && quote.type === type)
  const atmIv = (expiry: number) => {
    const calls = slice(expiry, "C")
    return calls.length === 0 ? null : interpolate(calls.map((quote) => ({ x: quote.strike, y: quote.iv })), calls[0].forward)
  }

  const month = nearest(30)
  const callIv = month && interpolate(slice(month, "C").map((quote) => ({ x: callDelta(quote, now), y: quote.iv })), 0.25)
  const putIv = month && interpolate(slice(month, "P").map((quote) => ({ x: 1 - callDelta(quote, now), y: quote.iv })), 0.25)
  const frontIv = atmIv(nearest(7))
  const backIv = atmIv(nearest(90))

  const openInterest = (type: "C" | "P") =>
    live.filter((quote) => quote.type === type).reduce((sum, quote) => sum + quote.openInterest, 0)
  const callOi = openInterest("C")

  const expiryOi = (expiry: number) =>
    live.filter((quote) => quote.expiry === expiry).reduce((sum, quote) => sum + quote.openInterest, 0)
  const main = expiries.filter((expiry) => expiry - now < 45 * DAY_MS).sort((a, b) => expiryOi(b) - expiryOi(a))[0]
  const chain = live.filter((quote) => quote.expiry === main)
  const payout = (settle: number) =>
    chain.reduce(
      (sum, quote) =>
        sum + quote.openInterest * Math.max(0, quote.type === "C" ? settle - quote.strike : quote.strike - settle),
      0,
    )
  const maxPain = [...new Set(chain.map((quote) => quote.strike))].sort((a, b) => payout(a) - payout(b))[0]

  return {
    skew25: callIv && putIv ? putIv - callIv : null,
    termSlope: frontIv && backIv ? frontIv - backIv : null,
    putCallOi: callOi > 0 ? openInterest("P") / callOi : null,
    maxPainGap: maxPain ? (maxPain / chain[0].forward - 1) * 100 : null,
  }
}
