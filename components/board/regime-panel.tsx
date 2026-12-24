"use client"

import { useMemo } from "react"

import type { CryptoOverview } from "@/lib/board/crypto/overview"
import type { HorizonOutcome } from "@/lib/board/regime"
import { REGIME_COPY } from "@/lib/board/regime-copy"
import type { MetricAxis } from "@/lib/board/types"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { BoardChart, type ChartPane } from "./board-chart"
import { formatDate, formatUsd } from "./format"
import { PriceLadder } from "./price-ladder"
import { ScoreBar } from "./score-bar"

function AxisMeter({ axis, score, title, ends }: { axis: MetricAxis; score: number; title: string; ends: [string, string] }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-sm tabular-nums">
          <strong className="text-lg">{Math.round(score)}</strong>
          <span className="text-muted-foreground"> / 100</span>
        </span>
      </div>
      <ScoreBar position={score} axis={axis} score={score} className="mt-2" />
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </div>
    </div>
  )
}

const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(0)}%`

export function EvidenceTable({ overview }: { overview: CryptoOverview }) {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const cells = (horizons: HorizonOutcome[]) => {
    const [, quarter, year] = horizons
    return [
      signed(quarter.medianReturn), `${quarter.hitRate.toFixed(0)}%`,
      signed(year.medianReturn), `${year.hitRate.toFixed(0)}%`, `${year.medianDrawdown.toFixed(0)}%`,
    ]
  }
  const rows = [
    ...overview.evidence.map((entry) => ({
      key: entry.regime as string,
      name: REGIME_COPY[entry.regime].name[locale],
      episodes: String(entry.episodes),
      cells: cells(entry.horizons),
    })),
    { key: "baseline", name: zh ? "全部日期（对照）" : "All days (baseline)", episodes: "–", cells: cells(overview.baseline) },
  ]
  const headers = zh
    ? ["独立次数", "90 天中位", "90 天胜率", "1 年中位", "1 年胜率", "1 年内最深浮亏"]
    : ["Visits", "90d median", "90d wins", "1y median", "1y wins", "Typical worst dip"]
  /** Phones keep visits, win rates and the worst dip; medians return from the small breakpoint up. */
  const columnClass = (column: number) => cn("px-2 text-right", (column === 1 || column === 3) && "hidden sm:table-cell")
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm sm:min-w-[34rem] tabular-nums">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col" className="py-1.5 pr-3 text-left font-normal">{zh ? "当时的状态" : "State at the time"}</th>
            {headers.map((header, column) => (
              <th key={header} scope="col" className={cn("py-1.5 font-normal", columnClass(column))}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={cn("border-t", row.key === overview.current.regime && "bg-muted/70 font-semibold")}>
              <th scope="row" className="py-2 pr-3 text-left font-[inherit]">
                {row.name}
                {row.key === overview.current.regime && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">{zh ? "现在" : "now"}</span>
                )}
              </th>
              <td className={columnClass(0)}>{row.episodes}</td>
              {row.cells.map((cell, index) => (
                <td key={headers[index + 1]} className={columnClass(index + 1)}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function RegimePanel({ overview }: { overview: CryptoOverview }) {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const { current } = overview
  const copy = REGIME_COPY[current.regime]

  const panes = useMemo<ChartPane[]>(
    () => [
      {
        weight: 3,
        log: true,
        format: formatUsd,
        lines: [{ label: "BTC", color: "ink", points: overview.history.map(({ time, price }) => ({ time, value: price })) }],
      },
      {
        weight: 2,
        format: (value) => value.toFixed(0),
        references: [{ value: 50, label: "50" }],
        lines: [
          { label: zh ? "估值" : "Valuation", color: "warm", points: overview.history.map(({ time, valuation }) => ({ time, value: valuation })) },
          { label: zh ? "顺风" : "Tailwind", color: "cool", points: overview.history.map(({ time, tailwind }) => ({ time, value: tailwind })) },
        ],
      },
    ],
    [overview, zh],
  )

  return (
    <section aria-labelledby="regime-title" className="rounded-xl border bg-card">
      <div className="grid gap-6 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <div className="min-w-0 space-y-5">
          <div>
            <p className="text-sm text-muted-foreground">
              BTC {formatUsd(overview.price)} · {formatDate(overview.asOf, locale)}
            </p>
            <h2 id="regime-title" className="mt-1 text-2xl font-semibold tracking-tight text-balance">{copy.name[locale]}</h2>
            <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">{copy.meaning[locale]}</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <AxisMeter axis="valuation" score={current.valuation} title={zh ? "估值" : "Valuation"} ends={zh ? ["便宜", "昂贵"] : ["Cheap", "Expensive"]} />
            <AxisMeter axis="tailwind" score={current.tailwind} title={zh ? "趋势与资金" : "Trend and flows"} ends={zh ? ["逆风", "顺风"] : ["Headwind", "Tailwind"]} />
          </div>
          <EvidenceTable overview={overview} />
          <p className="text-xs leading-relaxed text-muted-foreground">
            {zh
              ? `2015 年以来的每日回放，每天只使用当时已知的数据。日期互相重叠，真正独立的样本只有“独立次数”那么多，覆盖不到三轮周期。这是历史统计，不是预测，也不构成投资建议。`
              : `Daily replay since 2015, using only data known on each day. Days overlap, so the real sample size is the number of visits, covering fewer than three cycles. This is history, not a forecast or investment advice.`}
          </p>
        </div>
        <PriceLadder price={overview.price} levels={overview.levels} />
      </div>
      <div className="border-t p-4 sm:p-5">
        <h3 className="text-sm font-medium">
          {zh ? "价格与两项评分的历史" : "Price and the two scores over time"}
          <span className="ml-3 inline-flex items-center gap-3 text-xs font-normal text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-board-warm" />{zh ? "估值" : "Valuation"}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-board-cool" />{zh ? "趋势与资金" : "Trend and flows"}</span>
          </span>
        </h3>
        <div className="mt-3">
          <BoardChart panes={panes} height={340} label="BTC price on a log scale with valuation and tailwind scores" />
        </div>
      </div>
    </section>
  )
}
