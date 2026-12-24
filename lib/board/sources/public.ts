import { fetchJson } from "../../data-sources/_fetch.ts"
import { DAY_MS, cleanSeries, toDaily } from "../stats.ts"
import type { Point } from "../types.ts"

interface CotRow {
  report_date_as_yyyy_mm_dd: string
  open_interest_all: string
  asset_mgr_positions_long: string
  asset_mgr_positions_short: string
  lev_money_positions_long: string
  lev_money_positions_short: string
}

/** Positions are as of Tuesday and published on Friday; stamp them with the day they became public. */
const COT_PUBLICATION_LAG_DAYS = 3

export async function fetchCmeBitcoinCot(): Promise<{ openInterest: Point[]; assetManagerNet: Point[]; leveragedNet: Point[] }> {
  const query = new URLSearchParams({
    $select:
      "report_date_as_yyyy_mm_dd,open_interest_all,asset_mgr_positions_long,asset_mgr_positions_short,lev_money_positions_long,lev_money_positions_short",
    $where: "cftc_contract_market_code='133741'",
    $order: "report_date_as_yyyy_mm_dd",
    $limit: "5000",
  })
  const rows =
    (await fetchJson<CotRow[]>(`https://publicreporting.cftc.gov/resource/gpe5-46if.json?${query}`, {
      revalidate: 21_600,
      timeoutMs: 15_000,
    })) ?? []
  const series = (read: (row: CotRow) => number): Point[] =>
    cleanSeries(
      rows.map((row) => ({
        time: Date.parse(`${row.report_date_as_yyyy_mm_dd.slice(0, 10)}T00:00:00Z`) + COT_PUBLICATION_LAG_DAYS * DAY_MS,
        value: read(row),
      })),
    )
  const netShare = (long: number, short: number, total: number) => ((long - short) / total) * 100
  return {
    openInterest: series((row) => Number(row.open_interest_all)),
    assetManagerNet: series((row) =>
      netShare(Number(row.asset_mgr_positions_long), Number(row.asset_mgr_positions_short), Number(row.open_interest_all)),
    ),
    leveragedNet: series((row) =>
      netShare(Number(row.lev_money_positions_long), Number(row.lev_money_positions_short), Number(row.open_interest_all)),
    ),
  }
}

export async function fetchWikipediaViews(article: string): Promise<Point[]> {
  const end = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10).replaceAll("-", "")
  const payload = await fetchJson<{ items?: { timestamp: string; views: number }[] }>(
    `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(article)}/daily/20150701/${end}`,
    { revalidate: 21_600, timeoutMs: 15_000, headers: { "User-Agent": "eatfear.com market dashboard" } },
  )
  return cleanSeries(
    (payload?.items ?? []).map(({ timestamp, views }) => ({
      time: Date.UTC(Number(timestamp.slice(0, 4)), Number(timestamp.slice(4, 6)) - 1, Number(timestamp.slice(6, 8))),
      value: views,
    })),
  )
}

export async function fetchFearGreed(): Promise<Point[]> {
  const payload = await fetchJson<{ data?: { value: string; timestamp: string }[] }>("https://api.alternative.me/fng/?limit=0", {
    revalidate: 1_800,
    timeoutMs: 12_000,
  })
  return toDaily((payload?.data ?? []).map((row) => ({ time: Number(row.timestamp) * 1_000, value: Number(row.value) })))
}

export async function fetchStablecoinSupply(): Promise<Point[]> {
  const payload = await fetchJson<{ date: string; totalCirculatingUSD?: { peggedUSD?: number } }[]>(
    "https://stablecoins.llama.fi/stablecoincharts/all",
    { revalidate: 3_600, timeoutMs: 15_000 },
  )
  return toDaily(
    (payload ?? []).flatMap((row) => {
      const value = row.totalCirculatingUSD?.peggedUSD
      return value ? [{ time: Number(row.date) * 1_000, value }] : []
    }),
  )
}

export async function fetchDefiTvl(): Promise<Point[]> {
  const payload = await fetchJson<{ date: number; tvl: number }[]>("https://api.llama.fi/v2/historicalChainTvl", {
    revalidate: 3_600,
    timeoutMs: 15_000,
  })
  return toDaily((payload ?? []).map((row) => ({ time: row.date * 1_000, value: row.tvl })))
}

export async function fetchDexVolume(): Promise<Point[]> {
  const payload = await fetchJson<{ totalDataChart?: [number, number][] }>(
    "https://api.llama.fi/overview/dexs?excludeTotalDataChart=false&excludeTotalDataChartBreakdown=true&dataType=dailyVolume",
    // Larger than the 2 MB data-cache limit; the route's CDN cache absorbs repeat visits.
    { revalidate: 0, timeoutMs: 15_000 },
  )
  return toDaily((payload?.totalDataChart ?? []).map(([time, value]) => ({ time: time * 1_000, value })))
}
