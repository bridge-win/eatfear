import { CRYPTO_METRICS, CRYPTO_PILLARS } from "./crypto/definitions.ts"
import { MACRO_METRICS, MACRO_PILLARS, STOCK_METRICS, STOCK_PILLARS } from "./market/definitions.ts"
import { HALVING_CYCLE_DAYS } from "./stats.ts"
import type { MetricDefinition, PillarDefinition } from "./types.ts"

export type BoardId = "crypto" | "stock" | "macro"

/** Business and rate cycles outlast a halving cycle, so equities and macro rank against ten years. */
const BUSINESS_CYCLE_DAYS = 3_650

export interface BoardDefinition {
  rankWindowDays: number
  pillars: PillarDefinition[]
  metrics: MetricDefinition[]
}

/** Safe to import from client components: definitions only, no data access. */
export const BOARDS: Record<BoardId, BoardDefinition> = {
  crypto: { rankWindowDays: HALVING_CYCLE_DAYS, pillars: CRYPTO_PILLARS, metrics: CRYPTO_METRICS },
  stock: { rankWindowDays: BUSINESS_CYCLE_DAYS, pillars: STOCK_PILLARS, metrics: STOCK_METRICS },
  macro: { rankWindowDays: BUSINESS_CYCLE_DAYS, pillars: MACRO_PILLARS, metrics: MACRO_METRICS },
}

export const isBoardId = (value: string): value is BoardId => value in BOARDS

export const metricsOf = (board: BoardId, pillar: string): MetricDefinition[] =>
  BOARDS[board].metrics.filter((metric) => metric.pillar === pillar)
