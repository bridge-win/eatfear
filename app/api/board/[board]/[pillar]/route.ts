import { NextResponse } from "next/server"

import { buildPillarPayload } from "@/lib/board/build"
import { loadPillar } from "@/lib/board/load"
import { BOARDS, isBoardId, metricsOf } from "@/lib/board/registry"

export const runtime = "nodejs"
export const maxDuration = 60

export async function GET(_: Request, { params }: { params: Promise<{ board: string; pillar: string }> }) {
  const { board, pillar } = await params
  if (!isBoardId(board) || !BOARDS[board].pillars.some((entry) => entry.id === pillar)) {
    return NextResponse.json({ error: "unknown_pillar" }, { status: 404 })
  }
  const series = await loadPillar(board, pillar)
  const payload = buildPillarPayload(board, pillar, metricsOf(board, pillar), series, BOARDS[board].rankWindowDays)
  const healthy = payload.readings.length > 0
  return NextResponse.json(payload, {
    status: healthy ? 200 : 503,
    headers: { "Cache-Control": healthy ? "public, s-maxage=900, stale-while-revalidate=86400" : "no-store" },
  })
}
