import { NextResponse } from "next/server"

import { buildMetricHistory } from "@/lib/board/build"
import { loadMetric } from "@/lib/board/load"
import { BOARDS, isBoardId } from "@/lib/board/registry"

export const runtime = "nodejs"
export const maxDuration = 60

const RANGE_DAYS: Record<string, number | null> = { "1y": 365, "4y": 1_461, max: null }

export async function GET(request: Request, { params }: { params: Promise<{ board: string; id: string }> }) {
  const { board, id } = await params
  const range = new URL(request.url).searchParams.get("range") ?? "4y"
  const definition = isBoardId(board) ? BOARDS[board].metrics.find((metric) => metric.id === id) : undefined
  if (!isBoardId(board) || !definition || !(range in RANGE_DAYS)) {
    return NextResponse.json({ error: "unknown_metric" }, { status: 404 })
  }
  const points = await loadMetric(board, definition)
  const history = buildMetricHistory(id, points, RANGE_DAYS[range], BOARDS[board].rankWindowDays)
  const healthy = history.points.length > 0
  return NextResponse.json(history, {
    status: healthy ? 200 : 503,
    headers: { "Cache-Control": healthy ? "public, s-maxage=1800, stale-while-revalidate=86400" : "no-store" },
  })
}
