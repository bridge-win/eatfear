import { mkdirSync, writeFileSync } from "node:fs"

import { buildMetricHistory, buildPillarPayload } from "../lib/board/build.ts"
import { loadChain } from "../lib/board/crypto/load.ts"
import { buildCryptoOverview } from "../lib/board/crypto/overview.ts"
import { loadPillar } from "../lib/board/load.ts"
import { BOARDS, metricsOf, type BoardId } from "../lib/board/registry.ts"

/** Runs every board against its live sources and fails when a metric that needs no key comes back empty. */
const OPTIONAL = new Set(["etfFlow5d"])
const outDir = process.argv[2] ?? "board-check"
mkdirSync(outDir, { recursive: true })

async function main() {
  const failures: string[] = []
  for (const board of Object.keys(BOARDS) as BoardId[]) {
    for (const { id: pillar } of BOARDS[board].pillars) {
      const started = Date.now()
      const series = await loadPillar(board, pillar)
      const payload = buildPillarPayload(board, pillar, metricsOf(board, pillar), series, BOARDS[board].rankWindowDays)
      writeFileSync(`${outDir}/${board}-${pillar}.json`, JSON.stringify(payload))
      for (const [id, points] of Object.entries(series)) {
        writeFileSync(`${outDir}/${board}-metric-${id}.json`, JSON.stringify(buildMetricHistory(id, points, 1_461, BOARDS[board].rankWindowDays)))
      }
      console.log(`\n## ${board}/${pillar} ${Date.now() - started}ms, ${Math.round(JSON.stringify(payload).length / 1024)} KB`)
      for (const reading of payload.readings) {
        const first = series[reading.id][0]
        const day = (time: number) => new Date(time).toISOString().slice(0, 10)
        console.log(
          `${reading.id.padEnd(22)} ${reading.value.toFixed(3).padStart(18)}  rank ${String(reading.percentile?.toFixed(0) ?? "-").padStart(3)}  ${day(first.time)} -> ${day(reading.time)}  n=${series[reading.id].length}`,
        )
      }
      for (const id of payload.missing) {
        console.log(`${id.padEnd(22)} MISSING`)
        if (!OPTIONAL.has(id)) failures.push(`${board}/${pillar}/${id}`)
      }
    }
  }

  const overview = buildCryptoOverview(await loadChain())
  writeFileSync(`${outDir}/crypto-overview.json`, JSON.stringify(overview))
  console.log("\n## regime", JSON.stringify(overview && { current: overview.current, levels: overview.levels, baseline: overview.baseline, evidence: overview.evidence }, null, 1))

  if (failures.length > 0 || !overview) {
    console.log(`::error::No data for ${failures.join(", ") || "crypto overview"}`)
    process.exitCode = 1
  }
}

void main()
