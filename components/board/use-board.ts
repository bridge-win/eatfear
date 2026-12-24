"use client"

import { pillarScore } from "@/lib/board/build"
import { BOARDS, metricsOf, type BoardId } from "@/lib/board/registry"
import type { MetricReading, PillarDefinition, PillarPayload } from "@/lib/board/types"
import { jsonFetcher, usePersistentSWR } from "@/lib/client-persistence"

const REFRESH_MS = 15 * 60_000

export interface PillarState {
  definition: PillarDefinition
  payload: PillarPayload | undefined
  score: number | null
  failed: boolean
  retry: () => void
}

/**
 * One request per pillar, so a slow or failed source only affects its own section.
 * `board` must stay constant for the lifetime of the component: its pillar list fixes the number of hooks.
 */
export function useBoard(board: BoardId): { pillars: PillarState[]; readings: Map<string, MetricReading> } {
  const pillars = BOARDS[board].pillars.map((definition): PillarState => {
    const { data, error, mutate } = usePersistentSWR<PillarPayload>(
      `board:${board}:${definition.id}`,
      `/api/board/${board}/${definition.id}`,
      jsonFetcher,
      { refreshInterval: REFRESH_MS },
    )
    return {
      definition,
      payload: data,
      score: data ? pillarScore(metricsOf(board, definition.id), data.readings) : null,
      failed: Boolean(error) && !data,
      retry: () => void mutate(),
    }
  })
  const readings = new Map(
    pillars.flatMap(({ payload }) => (payload?.readings ?? []).map((reading) => [reading.id, reading] as const)),
  )
  return { pillars, readings }
}
