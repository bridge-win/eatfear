import { NextResponse } from "next/server"

import { loadChain } from "@/lib/board/crypto/load"
import { buildCryptoOverview } from "@/lib/board/crypto/overview"

export const runtime = "nodejs"
export const maxDuration = 60

export async function GET() {
  const overview = buildCryptoOverview(await loadChain())
  if (!overview) return NextResponse.json({ error: "chain_data_unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } })
  return NextResponse.json(overview, {
    headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" },
  })
}
