"use client"

import { ExternalLink } from "lucide-react"
import { useMemo, useState } from "react"
import useSWR from "swr"

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import type { MetricHistory } from "@/lib/board/build"
import type { BoardId } from "@/lib/board/registry"
import type { MetricDefinition, MetricReading, Point } from "@/lib/board/types"
import { jsonFetcher } from "@/lib/client-persistence"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { BoardChart, type ChartPane } from "./board-chart"
import { formatDate, formatUsd, formatValue, rankCaption, scoreColor, scoreLabel } from "./format"

const RANGES = ["1y", "4y", "max"] as const
type Range = (typeof RANGES)[number]

interface MetricDetailProps {
  board: BoardId
  definition: MetricDefinition | null
  reading: MetricReading | undefined
  /** Shown above the metric so readers can see what price did at each extreme. */
  price?: Point[]
  onClose: () => void
}

export function MetricDetail({ board, definition, reading, price, onClose }: MetricDetailProps) {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const [range, setRange] = useState<Range>("4y")
  const hasHistory = (reading?.spark.length ?? 0) > 1
  const { data, error } = useSWR<MetricHistory>(
    definition && hasHistory ? `/api/board/${board}/metric/${definition.id}?range=${range}` : null,
    jsonFetcher,
    { keepPreviousData: true, revalidateOnFocus: false },
  )
  const history = data?.id === definition?.id ? data : undefined

  const panes = useMemo<ChartPane[]>(() => {
    if (!definition || !history || history.points.length < 2) return []
    const start = history.points[0].time
    const visiblePrice = (price ?? []).filter((point) => point.time >= start)
    const { bottom, top } = definition.reference ?? {}
    return [
      ...(visiblePrice.length > 1
        ? [{ weight: 2, log: true, format: formatUsd, lines: [{ label: "BTC", points: visiblePrice, color: "ink" as const }] }]
        : []),
      {
        weight: 3,
        format: (value: number) => formatValue(value, definition.unit, definition.digits),
        lines: [{ label: definition.name[locale], points: history.points }],
        references: [bottom, top].flatMap((value) =>
          value === undefined ? [] : [{ value, label: formatValue(value, definition.unit, Math.min(definition.digits, 2)) }],
        ),
      },
      ...(history.percentiles.length > 1
        ? [{
            weight: 1.4,
            format: (value: number) => value.toFixed(0),
            lines: [{ label: zh ? "分位" : "Rank", points: history.percentiles, color: "warm" as const }],
          }]
        : []),
    ]
  }, [definition, history, locale, price, zh])

  return (
    <Sheet open={definition !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-2xl">
        {definition && (
          <>
            <SheetHeader className="pr-12">
              <SheetTitle className="text-lg">{definition.name[locale]}</SheetTitle>
              <SheetDescription asChild>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {reading && (
                    <>
                      <span className="text-xl font-semibold tabular-nums text-foreground">
                        {formatValue(reading.value, definition.unit, definition.digits)}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="size-2 rounded-full" style={{ background: scoreColor(definition.axis, reading.score) }} />
                        {scoreLabel(definition.axis, reading.score, locale)}
                      </span>
                      <span>{rankCaption(reading, locale)}</span>
                    </>
                  )}
                </div>
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-5 px-4 pb-8">
              {hasHistory && (
                <section>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-1" role="group" aria-label={zh ? "时间范围" : "Time range"}>
                      {RANGES.map((option) => (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={range === option}
                          onClick={() => setRange(option)}
                          className={cn(
                            "min-h-8 rounded-md px-3 text-sm",
                            range === option ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60",
                          )}
                        >
                          {option === "max" ? (zh ? "全部" : "All") : option.toUpperCase()}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[price ? (zh ? "BTC 价格（对数）" : "BTC price (log)") : null, zh ? "指标" : "Metric", zh ? "历史分位 0–100" : "Rank, 0-100"]
                        .filter(Boolean)
                        .join(" / ")}
                    </p>
                  </div>
                  {panes.length > 0 ? (
                    <BoardChart panes={panes} height={price ? 440 : 340} label={definition.name.en} />
                  ) : (
                    <div className="flex h-[340px] items-center justify-center rounded-lg border text-sm text-muted-foreground">
                      {error ? (zh ? "历史数据暂时无法加载" : "History is unavailable right now") : zh ? "加载中…" : "Loading…"}
                    </div>
                  )}
                </section>
              )}

              <section>
                <h3 className="mb-1 text-sm font-semibold">{zh ? "原理" : "How it works"}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{definition.principle[locale]}</p>
              </section>
              <section>
                <h3 className="mb-1 text-sm font-semibold">{zh ? "怎么用" : "How to use it"}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{definition.usage[locale]}</p>
              </section>
              <dl className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-medium">{zh ? "计算公式" : "Formula"}</dt>
                  <dd className="mt-0.5 break-words font-mono text-xs leading-relaxed text-muted-foreground">{definition.formula}</dd>
                </div>
                <div>
                  <dt className="font-medium">{zh ? "数据来源" : "Source"}</dt>
                  <dd className="mt-0.5 text-muted-foreground">
                    <a href={definition.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
                      {definition.source}
                      <ExternalLink className="size-3" />
                    </a>
                    {reading && <span className="block text-xs">{zh ? "截至 " : "As of "}{formatDate(reading.time, locale)}</span>}
                  </dd>
                </div>
              </dl>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
