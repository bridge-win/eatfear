"use client"

import Link from "next/link"
import { useMemo } from "react"

import { pillarAxis } from "@/lib/board/build"
import type { CryptoOverview } from "@/lib/board/crypto/overview"
import { REGIME_COPY } from "@/lib/board/regime-copy"
import { BOARDS, metricsOf, type BoardId } from "@/lib/board/registry"
import type { LocalizedText, MetricReading } from "@/lib/board/types"
import { jsonFetcher, usePersistentSWR } from "@/lib/client-persistence"
import { useI18n } from "@/lib/i18n"

import { formatValue, rankCaption, scoreColor, scoreLabel } from "./format"
import { ScoreBar } from "./score-bar"
import { useBoard, type PillarState } from "./use-board"

/** Bitcoin metrics often hit extremes together, so each market gets the same number of slots. */
const EXTREMES_PER_BOARD = 4

const BOARD_NAMES: Record<BoardId, LocalizedText> = {
  crypto: { zh: "比特币", en: "Bitcoin" },
  stock: { zh: "美股", en: "US equities" },
  macro: { zh: "宏观", en: "Macro" },
}

function BoardCard({ board, pillars, headline }: { board: BoardId; pillars: PillarState[]; headline?: string }) {
  const { locale } = useI18n()
  return (
    <article className="relative rounded-xl border bg-card p-4 hover:border-foreground/25">
      <h3 className="text-base font-semibold">
        <Link href={`/${board}`} className="outline-none after:absolute after:inset-0 focus-visible:underline">{BOARD_NAMES[board][locale]}</Link>
      </h3>
      <p className="mt-0.5 text-sm text-muted-foreground">
        {headline ?? (locale === "zh" ? `${BOARDS[board].metrics.length} 项指标` : `${BOARDS[board].metrics.length} metrics`)}
      </p>
      <ul className="mt-4 space-y-3">
        {pillars.map(({ definition, score }) => {
          const axis = pillarAxis(metricsOf(board, definition.id))
          return (
            <li key={definition.id}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span>{definition.name[locale]}</span>
                <span className="text-xs text-muted-foreground">{score === null ? "…" : scoreLabel(axis, score, locale)}</span>
              </div>
              <ScoreBar position={score} axis={axis} score={score} className="mt-1.5" />
            </li>
          )
        })}
      </ul>
    </article>
  )
}

/** Live summary of every board, plus the readings furthest from their own normal. */
export function MarketPulse() {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const crypto = useBoard("crypto")
  const stock = useBoard("stock")
  const macro = useBoard("macro")
  const { data: overview } = usePersistentSWR<CryptoOverview>("board:crypto:overview", "/api/board/crypto/overview", jsonFetcher)

  const extremes = useMemo(() => {
    const sources: [BoardId, Map<string, MetricReading>][] = [["crypto", crypto.readings], ["stock", stock.readings], ["macro", macro.readings]]
    const seen = new Set<string>()
    return sources.flatMap(([board, readings]) =>
      BOARDS[board].metrics
        .flatMap((definition) => {
          const reading = readings.get(definition.id)
          return reading?.score === null || reading?.score === undefined ? [] : [{ board, definition, reading, distance: Math.abs(reading.score - 50) }]
        })
        .sort((a, b) => b.distance - a.distance)
        .filter(({ definition }) => {
          if (seen.has(definition.id)) return false
          seen.add(definition.id)
          return true
        })
        .slice(0, EXTREMES_PER_BOARD),
    )
  }, [crypto.readings, stock.readings, macro.readings])

  return (
    <div className="space-y-8">
      <section aria-labelledby="pulse-title">
        <h2 id="pulse-title" className="text-xl font-semibold tracking-tight">{zh ? "今天的市场状态" : "Where markets stand today"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {zh ? "蓝色对买方有利（便宜、顺风、平静），橙色相反。点开任一市场查看全部指标。" : "Blue favours buyers (cheap, supported, calm) and orange the opposite. Open a market for every metric."}
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <BoardCard board="crypto" pillars={crypto.pillars} headline={overview && REGIME_COPY[overview.current.regime].name[locale]} />
          <BoardCard board="stock" pillars={stock.pillars} />
          <BoardCard board="macro" pillars={macro.pillars} />
        </div>
      </section>

      {extremes.length > 0 && (
        <section aria-labelledby="extremes-title">
          <h2 id="extremes-title" className="text-xl font-semibold tracking-tight">{zh ? "当前最极端的读数" : "Most extreme readings now"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{zh ? "与自身历史相比偏离最大的指标，值得先看。" : "The metrics furthest from their own history, worth checking first."}</p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {extremes.map(({ board, definition, reading }) => (
              <li key={`${board}-${definition.id}`} className="relative rounded-lg border bg-card p-3 hover:border-foreground/25">
                <div className="flex items-start justify-between gap-2 text-sm">
                  <Link href={`/${board}#pillar-${definition.pillar}`} className="font-medium outline-none after:absolute after:inset-0 focus-visible:underline">
                    {definition.name[locale]}
                  </Link>
                  <span className="shrink-0 text-xs text-muted-foreground">{BOARD_NAMES[board][locale]}</span>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-lg font-semibold tabular-nums">{formatValue(reading.value, definition.unit, definition.digits)}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="size-2 rounded-full" style={{ background: scoreColor(definition.axis, reading.score) }} />
                    {scoreLabel(definition.axis, reading.score, locale)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{rankCaption(reading, locale)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
