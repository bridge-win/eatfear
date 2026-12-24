import { CRYPTO_LOADERS } from "./crypto/load.ts"
import { MARKET_RECIPES, createMarketData } from "./market/recipes.ts"
import { metricsOf, type BoardId } from "./registry.ts"
import type { MetricDefinition, Point } from "./types.ts"

/** Full daily history for every metric in a pillar. A failed upstream yields an empty series, never an exception. */
export async function loadPillar(board: BoardId, pillar: string): Promise<Record<string, Point[]>> {
  if (board === "crypto") return CRYPTO_LOADERS[pillar]()
  const data = createMarketData()
  const entries = await Promise.all(
    metricsOf(board, pillar).map(async ({ id }) => [id, await MARKET_RECIPES[id](data)] as const),
  )
  return Object.fromEntries(entries)
}

export async function loadMetric(board: BoardId, definition: MetricDefinition): Promise<Point[]> {
  if (board === "crypto") return (await CRYPTO_LOADERS[definition.pillar]())[definition.id] ?? []
  return MARKET_RECIPES[definition.id](createMarketData())
}
