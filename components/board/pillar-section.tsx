"use client"

import { pillarAxis } from "@/lib/board/build"
import { metricsOf, type BoardId } from "@/lib/board/registry"
import type { MetricDefinition } from "@/lib/board/types"
import { useI18n } from "@/lib/i18n"

import { scoreColor, scoreLabel } from "./format"
import { MetricCard } from "./metric-card"
import type { PillarState } from "./use-board"

interface PillarSectionProps {
  board: BoardId
  state: PillarState
  onOpen: (definition: MetricDefinition) => void
}

export function PillarSection({ board, state, onOpen }: PillarSectionProps) {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const { definition: pillar, payload, score, failed, retry } = state
  const definitions = metricsOf(board, pillar.id)
  const axis = pillarAxis(definitions)
  const readings = new Map((payload?.readings ?? []).map((reading) => [reading.id, reading]))
  const missing = definitions.filter((definition) => payload?.missing.includes(definition.id))

  return (
    <section id={`pillar-${pillar.id}`} aria-labelledby={`pillar-${pillar.id}-title`} className="scroll-mt-32 space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <h2 id={`pillar-${pillar.id}-title`} className="text-lg font-semibold">{pillar.name[locale]}</h2>
          <p className="text-sm text-muted-foreground">{pillar.question[locale]} {zh ? "适用周期：" : "Horizon: "}{pillar.horizon[locale]}</p>
        </div>
        {score !== null && (
          <p className="flex items-center gap-2 text-sm">
            <span className="size-2.5 rounded-full" style={{ background: scoreColor(axis, score) }} />
            <span className="font-medium">{scoreLabel(axis, score, locale)}</span>
            <span className="tabular-nums text-muted-foreground">{Math.round(score)} / 100</span>
          </p>
        )}
      </header>

      {failed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm text-muted-foreground">
          {zh ? "这一组数据源暂时没有响应。" : "The sources behind this section did not respond."}
          <button type="button" onClick={retry} className="min-h-9 rounded-md border px-3 text-foreground hover:bg-muted">{zh ? "重试" : "Try again"}</button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
          {definitions.map((definition) => {
            const reading = readings.get(definition.id)
            if (reading) return <MetricCard key={definition.id} definition={definition} reading={reading} onOpen={() => onOpen(definition)} />
            return payload ? null : <div key={definition.id} className="h-40 animate-pulse rounded-lg border bg-muted/30 sm:h-56" />
          })}
        </div>
      )}

      {missing.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {zh ? "暂无数据：" : "No data right now: "}
          {missing.map((definition) => `${definition.name[locale]} (${definition.source})`).join(zh ? "、" : ", ")}
        </p>
      )}
    </section>
  )
}
