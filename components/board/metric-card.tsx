"use client"

import { useState } from "react"

import type { MetricDefinition, MetricReading } from "@/lib/board/types"
import { useI18n } from "@/lib/i18n"

import { formatChange, formatDate, formatValue, rankCaption, scoreColor, scoreLabel } from "./format"
import { ScoreBar } from "./score-bar"
import { Sparkline } from "./sparkline"

interface MetricCardProps {
  definition: MetricDefinition
  reading: MetricReading
  onOpen: () => void
}

export function MetricCard({ definition, reading, onOpen }: MetricCardProps) {
  const { locale } = useI18n()
  const [hovered, setHovered] = useState<number | null>(null)
  const zh = locale === "zh"
  const point = hovered === null ? null : reading.spark[hovered]
  const change = formatChange(reading, definition)

  return (
    <article className="relative flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-2.5 transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-foreground/25 sm:gap-2 sm:p-3">
      <div className="flex flex-col items-start justify-between gap-x-2 gap-y-0.5 sm:flex-row">
        <h3 className="min-w-0 text-sm font-medium leading-snug">
          <button type="button" onClick={onOpen} className="text-left outline-none after:absolute after:inset-0 after:content-['']">
            {definition.name[locale]}
          </button>
        </h3>
        <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
          <span className="size-2 rounded-full" style={{ background: scoreColor(definition.axis, reading.score) }} />
          {scoreLabel(definition.axis, reading.score, locale)}
        </span>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-lg font-semibold tabular-nums sm:text-xl">
          {formatValue(point?.value ?? reading.value, definition.unit, definition.digits)}
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {point ? formatDate(point.time, locale) : change && `${change} · ${zh ? "30 日" : "30d"}`}
        </span>
      </div>

      {reading.spark.length > 1 ? (
        <div className="relative z-10">
          <Sparkline points={reading.spark} hovered={hovered} onHover={setHovered} />
        </div>
      ) : (
        <p className="flex h-12 items-center text-xs text-muted-foreground">
          {zh ? "实时快照，数据源不提供历史" : "Live snapshot; the source has no history"}
        </p>
      )}

      {reading.percentile !== null && (
        <div className="space-y-1.5">
          <ScoreBar position={reading.percentile} axis={definition.axis} score={reading.score} />
          <p className="text-xs text-muted-foreground">{rankCaption(reading, locale)}</p>
        </div>
      )}

      <p className="mt-auto hidden border-t pt-2 text-xs leading-relaxed text-muted-foreground sm:line-clamp-3">{definition.usage[locale]}</p>
    </article>
  )
}
