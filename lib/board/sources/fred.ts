import { fetchJson } from "../../data-sources/_fetch.ts"
import { cleanSeries } from "../stats.ts"
import type { Point } from "../types.ts"

interface ObservationsPayload {
  observations?: { date: string; value: string }[]
}

function toPoints(rows: [string, string][]): Point[] {
  return cleanSeries(
    rows.flatMap(([date, raw]) => (raw === "" || raw === "." ? [] : [{ time: Date.parse(`${date}T00:00:00Z`), value: Number(raw) }])),
  )
}

async function fetchCsv(seriesId: string, start: string): Promise<Point[]> {
  try {
    const response = await fetch(
      `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}&cosd=${start}`,
      { signal: AbortSignal.timeout(15_000), next: { revalidate: 3_600 } } as RequestInit,
    )
    if (!response.ok) return []
    const [, ...lines] = (await response.text()).trim().split("\n")
    return toPoints(lines.map((line) => line.trim().split(",") as [string, string]))
  } catch {
    return []
  }
}

/** Uses the API when a key is configured and FRED's public CSV export otherwise. */
export async function fetchFred(seriesId: string, start = "2010-01-01"): Promise<Point[]> {
  const key = process.env.FRED_API_KEY
  if (key) {
    const query = new URLSearchParams({ series_id: seriesId, api_key: key, file_type: "json", observation_start: start })
    const payload = await fetchJson<ObservationsPayload>(`https://api.stlouisfed.org/fred/series/observations?${query}`, {
      revalidate: 3_600,
      timeoutMs: 12_000,
    })
    const points = toPoints((payload?.observations ?? []).map((row) => [row.date, row.value]))
    if (points.length > 0) return points
  }
  return fetchCsv(seriesId, start)
}
