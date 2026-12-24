import { fetchJson } from "../../data-sources/_fetch.ts"
import { cleanSeries } from "../stats.ts"
import type { Point } from "../types.ts"

const BASE = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics"
const PAGE_SIZE = 10_000
/** Next.js refuses to cache responses above 2 MB; three metrics keep a full daily history under that. */
const METRICS_PER_REQUEST = 3

/** Metrics of the newest day arrive at different times; the ones still pending are null. */
type Row = Record<string, string | null>

interface Page {
  data?: Row[]
  next_page_url?: string
}

async function fetchPages(url: string): Promise<Row[]> {
  const rows: Row[] = []
  let next: string | undefined = url
  while (next) {
    const page: Page | null = await fetchJson<Page>(next, { revalidate: 3_600, timeoutMs: 20_000 })
    if (!page?.data) break
    rows.push(...page.data)
    next = page.next_page_url
  }
  return rows
}

/** Free community tier: no key, daily resolution, full history. Licence CC BY-NC 4.0, attribution required. */
export async function fetchCoinMetrics<M extends string>(
  asset: string,
  metrics: readonly M[],
  startDate = "2010-07-18",
): Promise<Record<M, Point[]>> {
  const chunks = Array.from({ length: Math.ceil(metrics.length / METRICS_PER_REQUEST) }, (_, index) =>
    metrics.slice(index * METRICS_PER_REQUEST, (index + 1) * METRICS_PER_REQUEST),
  )
  const pages = await Promise.all(
    chunks.map((chunk) => {
      const query = new URLSearchParams({
        assets: asset,
        metrics: chunk.join(","),
        frequency: "1d",
        start_time: startDate,
        page_size: String(PAGE_SIZE),
      })
      return fetchPages(`${BASE}?${query}`)
    }),
  )
  return Object.fromEntries(
    chunks.flatMap((chunk, index) =>
      chunk.map((metric) => [
        metric,
        cleanSeries(
          pages[index].flatMap((row) => {
            const value = row[metric]
            return value && row.time ? [{ time: Date.parse(row.time), value: Number(value) }] : []
          }),
        ),
      ]),
    ),
  ) as Record<M, Point[]>
}
