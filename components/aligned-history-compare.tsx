"use client"

import { startTransition, useEffect, useMemo, useRef, useState } from "react"
import {
  ColorType,
  CrosshairMode,
  LineSeries,
  type BarPrice,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type Logical,
  type LogicalRange,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
  type WhitespaceData,
} from "lightweight-charts"
import { useTheme } from "next-themes"
import { RefreshCw } from "lucide-react"

import { InfoPopover } from "@/components/info-popover"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { diffCorrelation, groupImportance, orderGroupsByImportance, orderGroupsByScore } from "@/lib/history-order"
import { cn } from "@/lib/utils"

export type AlignedHistoryUnit = "usd" | "cny" | "pct" | "ratio" | "raw" | "count"

export interface AlignedHistoryPoint {
  time: number
  value: number | null
}

export interface AlignedHistorySeries {
  key: string
  order?: number
  /** Higher = more important; drives sort order and pagination. */
  importance?: number
  tier?: "core" | "secondary"
  label: string
  color: string
  unit: AlignedHistoryUnit
  data: AlignedHistoryPoint[]
  info?: {
    title?: string
    description: string
    source?: string
  }
}

export interface AlignedHistoryGroup {
  key: string
  label?: string
  series: AlignedHistorySeries[]
}

export interface AlignedHistoryData {
  groups: AlignedHistoryGroup[]
  timeline?: number[]
}

interface SeriesGroup {
  key: string
  sourceKey: string
  label?: string
  paneIndex: number
  specs: AlignedHistorySeries[]
}

interface PaneChart {
  paneIndex: number
  specs: AlignedHistorySeries[]
  chart: IChartApi
  anchorSeries: ISeriesApi<"Line">
  seriesByKey: Map<string, ISeriesApi<"Line">>
  rawByKey: Map<string, Map<number, number>>
  containerEl: HTMLDivElement
}

interface HoverState {
  time: number
  x: number
}

interface HoverPaneTooltipItem {
  key: string
  order?: number
  label: string
  color: string
  time: string
  value: string
}

interface HoverPaneTooltip {
  key: number
  left: number
  top: number
  width: number
  items: HoverPaneTooltipItem[]
}

interface TimeAxisLabel {
  key: string
  label: string
  positionPct: number
  align: "start" | "center" | "end"
}

interface VisibleLogicalRange {
  from: number
  to: number
}

export interface AlignedHistoryCompareProps {
  data: AlignedHistoryData | null
  title: string
  infoDescription: string
  infoSource: string
  loading: boolean
  error: string | null
  loadingLabel: string
  noDataLabel: string
  seriesCountLabel: string
  expectedSeriesCount?: number
  maxSeriesPerPane?: number
  /** Series key used as the correlation reference for 相关性 ordering (e.g. btcPrice). */
  referenceKey?: string
  /** Group keys shown first by default (e.g. liquidations, open interest). */
  defaultPinned?: string[]
  /** localStorage key for the user's pinned order. */
  pinStorageKey?: string
  showFilterPanel?: boolean
  className?: string
}

const toUtc = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp
const LWC_VALUE_CAP = 8.9e13
const COMPACT_WIDTH = 560
/** Raw series share one price scale, so a second line with a different unit would be drawn flat. */
const MAX_SERIES_PER_PANE = 1
const DEFAULT_PANES_PER_PAGE = 40
const DAY_MS = 24 * 60 * 60 * 1000
const DESKTOP_TIME_LABEL_COUNT = 5
const COMPACT_TIME_LABEL_COUNT = 3
const INITIAL_RENDERED_PANES = 1
const RENDERED_PANE_CHUNK = 4
const MAX_PENDING_PANE_PLACEHOLDERS = 4

function formatRaw(value: number, unit: AlignedHistoryUnit): string {
  if (!Number.isFinite(value)) return "—"
  const abs = Math.abs(value)
  switch (unit) {
    case "usd":
    case "cny": {
      const prefix = unit === "cny" ? "¥" : "$"
      if (abs >= 1e12) return `${prefix}${(value / 1e12).toFixed(2)}T`
      if (abs >= 1e9) return `${prefix}${(value / 1e9).toFixed(2)}B`
      if (abs >= 1e6) return `${prefix}${(value / 1e6).toFixed(2)}M`
      if (abs >= 1e3) return `${prefix}${(value / 1e3).toFixed(2)}K`
      return `${prefix}${value.toFixed(2)}`
    }
    case "pct":
      return `${value >= 0 ? "+" : ""}${value.toFixed(3)}%`
    case "ratio":
      return value.toFixed(3)
    case "count":
      if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
      if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
      if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`
      return value.toFixed(0)
    default:
      if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
      if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
      if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`
      return value.toFixed(2)
  }
}

function formatPct(value: number): string {
  if (!Number.isFinite(value)) return "—"
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`
}

type AlignedLineData = Array<LineData<Time> | WhitespaceData<Time>>
interface PreparedLineSeries {
  lineData: AlignedLineData
  rawByTime: Map<number, number>
  plotScale: number
}

function getFinitePointMap(points: AlignedHistoryPoint[]): Map<UTCTimestamp, number> {
  const validPoints = new Map<UTCTimestamp, number>()
  for (const point of points) {
    if (point.value === null || !Number.isFinite(point.value)) continue
    validPoints.set(toUtc(point.time), point.value)
  }
  return validPoints
}

function getPlotScale(points: AlignedHistoryPoint[]): number {
  let maxAbs = 0
  for (const point of points) {
    if (point.value === null || !Number.isFinite(point.value)) continue
    maxAbs = Math.max(maxAbs, Math.abs(point.value))
  }
  if (maxAbs < LWC_VALUE_CAP) return 1
  return 1000 ** Math.ceil(Math.log(maxAbs / (LWC_VALUE_CAP / 2)) / Math.log(1000))
}

function toLineData(points: AlignedHistoryPoint[], timeline: number[], plotScale: number): AlignedLineData {
  const valuesByTime = getFinitePointMap(points)
  const timelineSeconds = Array.from(new Set([...timeline.map(toUtc), ...valuesByTime.keys()])).sort((a, b) => a - b)

  if (timelineSeconds.length === 0) {
    return Array.from(valuesByTime.entries())
      .sort(([a], [b]) => a - b)
      .map(([time, value]) => ({ time, value: value / plotScale }))
  }

  return timelineSeconds.map((time) => {
    const value = valuesByTime.get(time)
    if (value === undefined) return { time }
    const scaled = value / plotScale
    return Math.abs(scaled) < LWC_VALUE_CAP ? { time, value: scaled } : { time }
  })
}

function prepareLineSeries(points: AlignedHistoryPoint[], timeline: number[]): PreparedLineSeries {
  const rawByTime = getFinitePointMap(points)
  const plotScale = getPlotScale(points)
  return {
    lineData: toLineData(points, timeline, plotScale),
    rawByTime,
    plotScale,
  }
}

function toTimelineAnchorData(timeline: number[]): WhitespaceData<Time>[] {
  return Array.from(new Set(timeline.map(toUtc)))
    .sort((a, b) => a - b)
    .map((time) => ({ time }))
}

function summarize(points: AlignedHistoryPoint[]): { first: number; last: number; pct: number } | null {
  let first: number | null = null
  let last: number | null = null
  for (const point of points) {
    if (point.value === null || !Number.isFinite(point.value)) continue
    if (first === null) first = point.value
    last = point.value
  }
  if (first === null || last === null) return null
  const pct = first !== 0 ? (last / first - 1) * 100 : 0
  return { first, last, pct }
}

function getNearestValue(values: Map<number, number> | undefined, time: number): number | null {
  if (!values || values.size === 0) return null
  const exact = values.get(time)
  if (exact !== undefined) return exact

  let previousTime = -Infinity
  let previousValue: number | null = null
  let nextTime = Infinity
  let nextValue: number | null = null

  for (const [candidateTime, value] of values) {
    if (candidateTime <= time && candidateTime > previousTime) {
      previousTime = candidateTime
      previousValue = value
    }
    if (candidateTime > time && candidateTime < nextTime) {
      nextTime = candidateTime
      nextValue = value
    }
  }

  return previousValue ?? nextValue
}

function getTimelineForGroups(baseTimeline: number[] | undefined, groups: SeriesGroup[]): number[] {
  const timeline = new Set<number>(baseTimeline ?? [])
  for (const group of groups) {
    for (const series of group.specs) {
      for (const point of series.data) {
        if (Number.isFinite(point.time)) timeline.add(point.time)
      }
    }
  }
  return Array.from(timeline).sort((a, b) => a - b)
}

function getGroups(orderedGroups: AlignedHistoryGroup[], maxSeriesPerPane: number, enabledGroups?: Set<string>): SeriesGroup[] {
  const groups: SeriesGroup[] = []
  for (const group of orderedGroups) {
    if (enabledGroups && !enabledGroups.has(group.key)) continue
    const specs = group.series.filter((series) => series.data.length > 0)
    for (let index = 0; index < specs.length; index += maxSeriesPerPane) {
      const chunk = specs.slice(index, index + maxSeriesPerPane)
      groups.push({
        key: `${group.key}-${index / maxSeriesPerPane}`,
        sourceKey: group.key,
        label: group.label,
        paneIndex: groups.length,
        specs: chunk,
      })
    }
  }
  return groups
}

function getTimelineRange(timeline: number[]): { from: UTCTimestamp; to: UTCTimestamp } | null {
  if (timeline.length < 2) return null
  return { from: toUtc(timeline[0]), to: toUtc(timeline[timeline.length - 1]) }
}

function shouldShowTime(timeline: number[]): boolean {
  if (timeline.length < 2) return false
  const spanMs = timeline[timeline.length - 1] - timeline[0]
  return spanMs <= 3 * DAY_MS
}

function pad2(value: number): string {
  return String(value).padStart(2, "0")
}

function formatTimeAxisLabel(time: number, spanMs: number, includeDateForShortRange: boolean): string {
  const date = new Date(time)
  const year = date.getUTCFullYear()
  const month = pad2(date.getUTCMonth() + 1)
  const day = pad2(date.getUTCDate())
  const hour = pad2(date.getUTCHours())
  const minute = pad2(date.getUTCMinutes())
  if (spanMs <= DAY_MS) {
    return includeDateForShortRange ? `${month}-${day} ${hour}:${minute}` : `${hour}:${minute}`
  }
  if (spanMs <= 3 * DAY_MS) return `${month}-${day} ${hour}:${minute}`
  if (spanMs > 8 * 365 * DAY_MS) return String(year)
  if (spanMs > 370 * DAY_MS) return `${year}-${month}`
  return `${month}-${day}`
}

function formatHoverTime(time: number): string {
  const date = new Date(time * 1000)
  const year = date.getUTCFullYear()
  const month = pad2(date.getUTCMonth() + 1)
  const day = pad2(date.getUTCDate())
  const hour = pad2(date.getUTCHours())
  const minute = pad2(date.getUTCMinutes())
  return `${year}-${month}-${day} ${hour}:${minute}`
}

function isSameUtcDate(a: number, b: number): boolean {
  const left = new Date(a)
  const right = new Date(b)
  return (
    left.getUTCFullYear() === right.getUTCFullYear() &&
    left.getUTCMonth() === right.getUTCMonth() &&
    left.getUTCDate() === right.getUTCDate()
  )
}

function getTimeAxisLabels(
  timeline: number[],
  isCompact: boolean,
  visibleLogicalRange: VisibleLogicalRange | null,
): TimeAxisLabel[] {
  if (timeline.length === 0) return []
  const labelCount = Math.min(isCompact ? COMPACT_TIME_LABEL_COUNT : DESKTOP_TIME_LABEL_COUNT, timeline.length)
  const rangeFrom =
    visibleLogicalRange && Number.isFinite(visibleLogicalRange.from)
      ? Math.max(0, Math.min(timeline.length - 1, visibleLogicalRange.from))
      : 0
  const rangeTo =
    visibleLogicalRange && Number.isFinite(visibleLogicalRange.to)
      ? Math.max(rangeFrom, Math.min(timeline.length - 1, visibleLogicalRange.to))
      : timeline.length - 1
  const startIndex = Math.max(0, Math.min(timeline.length - 1, Math.floor(rangeFrom)))
  const endIndex = Math.max(startIndex, Math.min(timeline.length - 1, Math.ceil(rangeTo)))
  const start = timeline[startIndex]
  const end = timeline[endIndex]
  const spanMs = Math.max(end - start, 1)
  const includeDateForShortRange = spanMs <= DAY_MS && !isSameUtcDate(start, end)
  const spanLogical = Math.max(rangeTo - rangeFrom, 1)
  const usedIndices = new Set<number>()

  return Array.from({ length: labelCount })
    .map((_, index) => {
      const logical = rangeFrom + (spanLogical * index) / Math.max(labelCount - 1, 1)
      const dataIndex = Math.max(0, Math.min(timeline.length - 1, Math.round(logical)))
      const positionPct = ((logical - rangeFrom) / spanLogical) * 100
      return { dataIndex, positionPct }
    })
    .filter(({ dataIndex }) => {
      if (usedIndices.has(dataIndex)) return false
      usedIndices.add(dataIndex)
      return true
    })
    .map(({ dataIndex, positionPct }) => {
      const time = timeline[dataIndex]
      const align = positionPct < 8 ? "start" : positionPct > 92 ? "end" : "center"
      return {
        key: `${time}-${dataIndex}-${Math.round(positionPct * 100)}`,
        label: formatTimeAxisLabel(time, spanMs, includeDateForShortRange),
        positionPct,
        align,
      }
    })
}

function HistoryPaneLoading({
  paneIndex,
  seriesCount,
  maxSeriesPerPane,
  loadingLabel,
}: {
  paneIndex: number
  seriesCount: number
  maxSeriesPerPane: number
  loadingLabel: string
}) {
  const rowCount = Math.max(1, Math.min(seriesCount, maxSeriesPerPane))
  return (
    <section
      data-history-loading-group
      data-history-loading-pane={paneIndex}
      className="border-t border-border/50 pt-px first:border-t-0 first:pt-0 sm:pt-0.5"
    >
      <div className="mb-px grid grid-cols-2 items-center gap-x-1.5 gap-y-px">
        {Array.from({ length: rowCount }, (_, index) => (
          <div
            key={index}
            data-history-loading-series
            className="grid h-3.5 min-w-0 grid-cols-[1.35rem_auto_minmax(0,1fr)_4.1rem_2.8rem] items-center gap-0.5 sm:grid-cols-[1.55rem_auto_minmax(0,1fr)_4.5rem_3.2rem] sm:gap-1"
          >
            <span className="text-[8px] font-semibold leading-none text-muted-foreground sm:text-[9px]">
              #{String(paneIndex * maxSeriesPerPane + index + 1).padStart(2, "0")}
            </span>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/30" />
            <span className="h-2.5 min-w-0 animate-pulse rounded bg-muted" />
            <span className="h-2.5 animate-pulse rounded bg-muted" />
            <span className="h-2.5 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
      <div className="h-[42px] w-full rounded-sm border border-dashed border-border/60 bg-muted/25 sm:h-[62px]">
        <div className="flex h-full items-center justify-center gap-1.5 text-[10px] text-muted-foreground">
          <RefreshCw className="h-3 w-3 animate-spin" />
          {loadingLabel}
        </div>
      </div>
      <div className="h-3.5 w-full pt-px sm:h-4">
        <div className="h-full border-t border-slate-500/25 dark:border-slate-400/25" />
      </div>
    </section>
  )
}

type CatalogGroup = { key: string; label: string; count: number; importance: number; corr: number | null; series: { key: string; label: string; importance: number; corr: number | null }[] }

function GroupFilterPanel({
  catalog, active, hidden, expanded, sortMode, hasCorr, pinned, width, onResize, onToggleGroup, onToggleSeries, onToggleExpand, onAll, onNone, onSortMode, onPin, onMove, onLocate, open, onOpenChange,
}: {
  catalog: CatalogGroup[]
  active: Set<string>
  hidden: Set<string>
  expanded: Set<string>
  sortMode: "corr" | "importance"
  hasCorr: boolean
  onToggleGroup: (key: string) => void
  onToggleSeries: (key: string) => void
  onToggleExpand: (key: string) => void
  onAll: () => void
  onNone: () => void
  onSortMode: (m: "corr" | "importance") => void
  pinned: string[]
  width: number
  onResize: (w: number) => void
  onPin: (key: string) => void
  onMove: (key: string, dir: -1 | 1) => void
  onLocate: (key: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const enabledCount = catalog.filter((g) => active.has(g.key)).length
  const fmtCorr = (c: number | null) => (c === null ? "—" : `ρ${c >= 0 ? "+" : "−"}${Math.abs(c).toFixed(2)}`)
  return (
    <aside
      className={cn("relative sticky top-32 z-10 max-h-[calc(100vh-8.5rem)] shrink-0 self-start overflow-y-auto rounded-md border border-border/60 bg-card/95 text-[11px] backdrop-blur")}
      style={{ width: open ? width : 32 }}
    >
      {open && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整筛选面板宽度"
          title="拖动调整宽度"
          onPointerDown={(e) => {
            e.preventDefault()
            const startX = e.clientX, startW = width
            const move = (ev: PointerEvent) => onResize(Math.min(560, Math.max(220, startW + ev.clientX - startX)))
            const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up) }
            window.addEventListener("pointermove", move); window.addEventListener("pointerup", up)
          }}
          className="absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize hover:bg-primary/40 active:bg-primary/60"
        />
      )}
      <div className="flex items-center justify-between px-1.5 py-1">
        {open && <span className="font-medium">分组筛选 <span className="text-muted-foreground">{enabledCount}/{catalog.length}</span></span>}
        <button type="button" onClick={() => onOpenChange(!open)} className="rounded px-1 text-muted-foreground hover:text-foreground" aria-label={open ? "收起筛选" : "展开筛选"}>{open ? "«" : "»"}</button>
      </div>
      {open && (
        <>
          <div className="flex flex-wrap items-center gap-1 px-1.5 pb-1">
            <button type="button" onClick={onAll} className="rounded border border-border px-1.5 py-0.5 hover:text-foreground">全选</button>
            <button type="button" onClick={onNone} className="rounded border border-border px-1.5 py-0.5 hover:text-foreground">清空</button>
            <span className="ml-auto text-muted-foreground">排序</span>
            <select value={sortMode} onChange={(e) => onSortMode(e.target.value as "corr" | "importance")} className="rounded border border-border bg-transparent px-1 py-0.5">
              <option value="corr" disabled={!hasCorr}>与参考相关性</option>
              <option value="importance">设计重要度</option>
            </select>
          </div>
          <div className="border-t border-border/60">
            {catalog.map((g) => {
              const isOpen = expanded.has(g.key)
              const isPinned = pinned.includes(g.key)
              const visibleInGroup = g.series.filter((x) => !hidden.has(x.key)).length
              return (
                <div key={g.key} className="border-b border-border/40 last:border-0">
                  <div className="group/row flex items-center gap-1 px-1.5 py-1 hover:bg-muted/40">
                    <input type="checkbox" checked={active.has(g.key)} onChange={() => onToggleGroup(g.key)} className="accent-primary" aria-label={`显示 ${g.label}`} />
                    <button type="button" onClick={() => onToggleExpand(g.key)} className="w-3 shrink-0 text-muted-foreground" aria-label={isOpen ? "收起" : "展开"}>{isOpen ? "▾" : "▸"}</button>
                    <button type="button" onClick={() => onLocate(g.key)} className="min-w-0 flex-1 truncate text-left hover:underline" title={`定位到「${g.label}」的图表`}>{g.label}</button>
                    <span className="shrink-0 whitespace-nowrap text-[10px] tabular-nums text-muted-foreground" title="可见/总数 · 排序依据">{visibleInGroup}/{g.count}<span className="opacity-60"> {sortMode === "corr" ? fmtCorr(g.corr) : `R${Math.round(g.importance)}`}</span></span>
                    <span className="flex shrink-0 items-center gap-px text-[11px] leading-none">
                      <button type="button" disabled={!isPinned} onClick={() => onMove(g.key, -1)} className="w-3.5 rounded text-muted-foreground hover:text-foreground disabled:invisible" aria-label="上移" title="上移">↑</button>
                      <button type="button" disabled={!isPinned} onClick={() => onMove(g.key, 1)} className="w-3.5 rounded text-muted-foreground hover:text-foreground disabled:invisible" aria-label="下移" title="下移">↓</button>
                      <button type="button" onClick={() => onPin(g.key)} className={cn("w-4 rounded text-muted-foreground hover:text-foreground", isPinned && "text-primary")} aria-label={isPinned ? "取消置顶" : "置顶"} title={isPinned ? "取消置顶" : "置顶"}>{isPinned ? "📌" : "📍"}</button>
                    </span>
                  </div>
                  {isOpen && (
                    <div className="border-t border-border/30 bg-background/40 pb-1">
                      {g.series.map((x) => (
                        <label key={x.key} className="flex cursor-pointer items-center gap-1.5 py-0.5 pl-6 pr-1.5 hover:bg-muted/40">
                          <input type="checkbox" checked={active.has(g.key) && !hidden.has(x.key)} disabled={!active.has(g.key)} onChange={() => onToggleSeries(x.key)} className="accent-primary" />
                          <span className="min-w-0 flex-1 truncate" title={x.label}>{x.label}</span>
                          <span className="tabular-nums text-muted-foreground">{sortMode === "corr" ? fmtCorr(x.corr) : `R${Math.round(x.importance)}`}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <p className="px-1.5 py-1 text-[10px] leading-snug text-muted-foreground">
            📌 置顶的组固定在最前(可用 ↑↓ 调整顺序),其余按{sortMode === "corr" ? " |ρ| 排序——ρ 是该曲线变动与参考价格变动在当前窗口内的相关系数,共动不是因果" : "设计重要度 R 排序(手工权重,非实测)"}。点组名可定位到对应图表。
          </p>
        </>
      )}
    </aside>
  )
}

function Pager({ page, pageCount, panesPerPage, onPage, onPanesPerPage, paneCount }: { page: number; pageCount: number; panesPerPage: number; onPage: (p: number) => void; onPanesPerPage: (n: number) => void; paneCount: number }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-1 text-[11px] text-muted-foreground">
      <span>按重要度排序 · 共 {paneCount} 个面板</span>
      <div className="flex items-center gap-1">
        <label>每页 <select value={Number.isFinite(panesPerPage) ? String(panesPerPage) : "all"} onChange={(e) => onPanesPerPage(e.target.value === "all" ? Infinity : Number(e.target.value))} className="rounded border border-border bg-transparent px-1 py-0.5">{[10, 20, 40].map((n) => <option key={n} value={n}>{n}</option>)}<option value="all">全部</option></select> 面板</label>
        {Number.isFinite(panesPerPage) && (
          <>
            <button type="button" disabled={page <= 0} onClick={() => onPage(page - 1)} className="rounded border border-border px-1.5 py-0.5 disabled:opacity-40">‹ 上一页</button>
            <span className="tabular-nums">{page + 1} / {pageCount}</span>
            <button type="button" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)} className="rounded border border-border px-1.5 py-0.5 disabled:opacity-40">下一页 ›</button>
          </>
        )}
      </div>
    </div>
  )
}

export function AlignedHistoryCompare({
  data,
  title,
  infoDescription,
  infoSource,
  loading,
  error,
  loadingLabel,
  noDataLabel,
  seriesCountLabel,
  expectedSeriesCount,
  maxSeriesPerPane = MAX_SERIES_PER_PANE,
  referenceKey,
  defaultPinned,
  pinStorageKey,
  showFilterPanel = true,
  className,
}: AlignedHistoryCompareProps) {
  const { resolvedTheme } = useTheme()
  const cardRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const loadMoreRef = useRef<HTMLDivElement | null>(null)
  const chartsRef = useRef<PaneChart[]>([])
  const hiddenRef = useRef<Set<string>>(new Set())
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [hoverState, setHoverState] = useState<HoverState | null>(null)
  const [cardWidth, setCardWidth] = useState(0)
  const [visibleLogicalRange, setVisibleLogicalRange] = useState<VisibleLogicalRange | null>(null)
  const [renderedPaneCount, setRenderedPaneCount] = useState(0)
  const [enabledGroups, setEnabledGroups] = useState<Set<string> | null>(null)
  const [page, setPage] = useState(0)
  const [panesPerPage, setPanesPerPage] = useState<number>(DEFAULT_PANES_PER_PAGE)   // Infinity = 显示全部
  const [filterOpen, setFilterOpen] = useState(false)
  const [sortMode, setSortMode] = useState<"corr" | "importance">("corr")
  // Pinned groups render first, in this order; persisted so a curated watch order sticks.
  const [pinned, setPinned] = useState<string[]>(() => {
    if (typeof window === "undefined" || !pinStorageKey) return defaultPinned ?? []
    try { const raw = window.localStorage.getItem(pinStorageKey); if (raw) { const v = JSON.parse(raw); if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v } } catch {}
    return defaultPinned ?? []
  })
  useEffect(() => { if (pinStorageKey && typeof window !== "undefined") { try { window.localStorage.setItem(pinStorageKey, JSON.stringify(pinned)) } catch {} } }, [pinned, pinStorageKey])
  const [scrollTarget, setScrollTarget] = useState<string | null>(null)
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    if (typeof window === "undefined") return 300
    const raw = window.localStorage.getItem("history-compare:filter-width")
    const n = raw ? Number(raw) : NaN
    return Number.isFinite(n) ? Math.min(560, Math.max(220, n)) : 300
  })
  useEffect(() => { try { window.localStorage.setItem("history-compare:filter-width", String(panelWidth)) } catch {} }, [panelWidth])
  const applyPins = (groups: AlignedHistoryGroup[]) => {
    const byKey = new Map(groups.map((g) => [g.key, g]))
    const head = pinned.map((k) => byKey.get(k)).filter((g): g is AlignedHistoryGroup => Boolean(g))
    const tail = groups.filter((g) => !pinned.includes(g.key))
    return [...head, ...tail]
  }
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())
  const correlationByKey = useMemo(() => {
    const out = new Map<string, number | null>()
    if (!data || !referenceKey) return out
    const ref = data.groups.flatMap((g) => g.series).find((x) => x.key === referenceKey)
    if (!ref) return out
    for (const g of data.groups) for (const x of g.series) out.set(x.key, x.key === referenceKey ? 1 : diffCorrelation(x, ref))
    return out
  }, [data, referenceKey])
  const absCorr = (key: string) => { const v = correlationByKey.get(key); return v === null || v === undefined ? null : Math.abs(v) }
  const orderGroups = (groups: AlignedHistoryGroup[]) => applyPins(sortMode === "corr" && correlationByKey.size ? orderGroupsByScore(groups, (x) => absCorr(x.key)) : orderGroupsByImportance(groups))
  const initializedFilterLayout = useRef(false)
  const groupCatalog = useMemo(
    () => (data ? orderGroups(data.groups).map((g) => ({
      key: g.key, label: g.label ?? g.key,
      count: g.series.filter((x) => x.data.length > 0).length, importance: groupImportance(g),
      corr: g.series.reduce<number | null>((m, x) => { const c = absCorr(x.key); return c === null ? m : m === null ? c : Math.max(m, c) }, null),
      series: g.series.filter((x) => x.data.length > 0).map((x) => ({ key: x.key, label: x.label, importance: x.importance ?? 0, corr: correlationByKey.get(x.key) ?? null })),
    })) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, sortMode, correlationByKey, pinned],
  )
  const activeGroups = useMemo(() => enabledGroups ?? new Set(groupCatalog.map((g) => g.key)), [enabledGroups, groupCatalog])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allPanes = useMemo(() => (data ? getGroups(orderGroups(data.groups), maxSeriesPerPane, activeGroups) : []), [data, maxSeriesPerPane, activeGroups, sortMode, correlationByKey, pinned])
  const pageCount = Number.isFinite(panesPerPage) ? Math.max(1, Math.ceil(allPanes.length / panesPerPage)) : 1
  const safePage = Math.min(page, pageCount - 1)
  const groups = useMemo(
    () => (Number.isFinite(panesPerPage) ? allPanes.slice(safePage * panesPerPage, (safePage + 1) * panesPerPage) : allPanes).map((g, i) => ({ ...g, paneIndex: i })),
    [allPanes, safePage, panesPerPage],
  )
  const totalSeriesCount = useMemo(() => allPanes.reduce((count, group) => count + group.specs.length, 0), [allPanes])
  useEffect(() => { setPage(0) }, [activeGroups, panesPerPage])
  const scrollToGroup = (key: string) => {
    const paneIdx = allPanes.findIndex((g) => g.sourceKey === key)
    if (paneIdx < 0) return
    const targetPage = Number.isFinite(panesPerPage) ? Math.floor(paneIdx / panesPerPage) : 0
    if (targetPage !== safePage) setPage(targetPage)
    setScrollTarget(key)
  }
  useEffect(() => {
    if (!scrollTarget) return
    const el = document.querySelector<HTMLElement>(`[data-history-group-root="${scrollTarget}"]`)
    if (!el) return
    el.scrollIntoView({ behavior: "smooth", block: "center" })
    el.classList.add("ring-1", "ring-primary/60")
    const t = window.setTimeout(() => { el.classList.remove("ring-1", "ring-primary/60"); setScrollTarget(null) }, 1600)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollTarget, renderedPaneCount, safePage])
  const isCompact = cardWidth > 0 && cardWidth < COMPACT_WIDTH
  useEffect(() => {
    if (cardWidth === 0 || initializedFilterLayout.current) return
    initializedFilterLayout.current = true
    setFilterOpen(cardWidth >= 768)
  }, [cardWidth])
  const seriesCount = useMemo(() => groups.reduce((count, group) => count + group.specs.length, 0), [groups])
  const renderedGroups = useMemo(
    () => groups.slice(0, renderedPaneCount),
    [groups, renderedPaneCount],
  )
  const timeline = useMemo(
    () => (data ? getTimelineForGroups(data.timeline, renderedGroups) : []),
    [data, renderedGroups],
  )
  const renderedSeriesCount = useMemo(
    () => renderedGroups.reduce((count, group) => count + group.specs.length, 0),
    [renderedGroups],
  )

  useEffect(() => {
    if (groups.length === 0) {
      setRenderedPaneCount(0)
      return () => {}
    }

    setRenderedPaneCount((previous) => {
      // "全部" means every pane is mounted now; a page-sized selection still mounts
      // its first pane and grows on scroll.
      const next = Number.isFinite(panesPerPage)
        ? Math.min(Math.max(INITIAL_RENDERED_PANES, panesPerPage), groups.length)
        : groups.length
      return previous === next ? previous : next
    })
  }, [groups, panesPerPage])

  useEffect(() => {
    const sentinel = loadMoreRef.current
    if (!sentinel || renderedPaneCount >= groups.length) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        startTransition(() => {
          setRenderedPaneCount((previous) => Math.min(groups.length, previous + RENDERED_PANE_CHUNK))
        })
      },
      { rootMargin: "160px 0px", threshold: 0.1 },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [groups.length, renderedPaneCount])

  useEffect(() => {
    hiddenRef.current = hidden
  }, [hidden])

  useEffect(() => {
    const card = cardRef.current
    if (!card) return

    const updateWidth = () => {
      const next = Math.round(card.getBoundingClientRect().width)
      setCardWidth((previous) => (previous === next ? previous : next))
    }
    updateWidth()

    const observer = new ResizeObserver(updateWidth)
    observer.observe(card)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!data) return
    const validKeys = new Set(groups.flatMap((group) => group.specs.map((spec) => spec.key)))
    setHidden((previous) => {
      const next = new Set(Array.from(previous).filter((key) => validKeys.has(key)))
      return next.size === previous.size ? previous : next
    })
  }, [data, groups])

  useEffect(() => {
    if (!gridRef.current || !data || renderedSeriesCount === 0 || timeline.length === 0) return
    const grid = gridRef.current

    const isDark = resolvedTheme !== "light"
    const textColor = isDark ? "rgba(248,250,252,0.96)" : "rgba(15,23,42,0.96)"
    const axisColor = isDark ? "rgba(203,213,225,0.42)" : "rgba(71,85,105,0.38)"
    const gridColor = isDark ? "rgba(148,163,184,0.10)" : "rgba(148,163,184,0.14)"
    const sharedRange = getTimelineRange(timeline)
    const timeVisible = shouldShowTime(timeline)
    const timelineAnchorData = toTimelineAnchorData(timeline)
    const sharedLogicalRange =
      timelineAnchorData.length > 1
        ? ({ from: 0 as Logical, to: (timelineAnchorData.length - 1) as Logical } satisfies LogicalRange)
        : null
    const nextLogicalRange = sharedLogicalRange ? { from: Number(sharedLogicalRange.from), to: Number(sharedLogicalRange.to) } : null
    setVisibleLogicalRange((previous) => {
      if (!previous && !nextLogicalRange) return previous
      if (previous && nextLogicalRange && previous.from === nextLogicalRange.from && previous.to === nextLogicalRange.to) return previous
      return nextLogicalRange
    })

    const panes: PaneChart[] = []
    renderedGroups.forEach((group) => {
      const containerEl = grid.querySelector<HTMLDivElement>(`[data-pane="${group.paneIndex}"]`)
      if (!containerEl) return
      const chart = createChart(containerEl, {
        autoSize: true,
        layout: {
          background: { type: ColorType.Solid, color: "transparent" },
          textColor,
          fontSize: isCompact ? 8 : 9,
          attributionLogo: false,
        },
        grid: { vertLines: { visible: false }, horzLines: { color: gridColor } },
        rightPriceScale: {
          visible: true,
          borderVisible: true,
          borderColor: axisColor,
          scaleMargins: isCompact ? { top: 0.18, bottom: 0.18 } : { top: 0.1, bottom: 0.1 },
          entireTextOnly: true,
          minimumWidth: isCompact ? 52 : 84,
        },
        timeScale: {
          visible: false,
          borderVisible: false,
          borderColor: axisColor,
          timeVisible,
          secondsVisible: false,
          rightOffset: 0,
          fixLeftEdge: true,
          fixRightEdge: true,
          lockVisibleTimeRangeOnResize: true,
        },
        crosshair: { mode: CrosshairMode.Magnet, vertLine: { width: 1 }, horzLine: { visible: false } },
        handleScroll: {
          mouseWheel: false,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: false,
        },
        handleScale: {
          mouseWheel: false,
          pinch: true,
          axisPressedMouseMove: { time: true, price: false },
          axisDoubleClickReset: { time: true, price: false },
        },
      })

      const anchorSeries = chart.addSeries(LineSeries, {
        color: "rgba(0,0,0,0)",
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceScaleId: "timeline-anchor",
      })
      anchorSeries.setData(timelineAnchorData)

      const seriesByKey = new Map<string, ISeriesApi<"Line">>()
      const rawByKey = new Map<string, Map<number, number>>()
      for (const spec of group.specs) {
        const prepared = prepareLineSeries(spec.data, timeline)
        const series = chart.addSeries(LineSeries, {
          color: spec.color,
          lineWidth: group.specs.length === 1 ? 2 : 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: true,
          crosshairMarkerRadius: isCompact ? 2 : 3,
          priceFormat: {
            type: "custom",
            formatter: (value: BarPrice) => formatRaw(Number(value) * prepared.plotScale, spec.unit),
            minMove: 0.0001,
          },
        })
        series.setData(prepared.lineData)
        seriesByKey.set(spec.key, series)
        rawByKey.set(spec.key, prepared.rawByTime)
      }

      if (sharedRange) chart.timeScale().setVisibleRange(sharedRange)
      if (sharedLogicalRange) {
        chart.timeScale().setVisibleLogicalRange(sharedLogicalRange)
      } else {
        chart.timeScale().fitContent()
      }

      panes.push({
        paneIndex: group.paneIndex,
        specs: group.specs,
        chart,
        anchorSeries,
        seriesByKey,
        rawByKey,
        containerEl,
      })
    })
    chartsRef.current = panes

    let syncing = false
    const syncRange = (sourceIndex: number) => (range: LogicalRange | null) => {
      if (syncing || !range) return
      const nextRange = { from: Number(range.from), to: Number(range.to) }
      setVisibleLogicalRange((previous) => {
        if (previous && previous.from === nextRange.from && previous.to === nextRange.to) return previous
        return nextRange
      })
      syncing = true
      try {
        for (let index = 0; index < panes.length; index += 1) {
          if (index === sourceIndex) continue
          panes[index].chart.timeScale().setVisibleLogicalRange(range)
        }
      } finally {
        syncing = false
      }
    }
    panes.forEach((pane, index) => {
      pane.chart.timeScale().subscribeVisibleLogicalRangeChange(syncRange(index))
    })

    let crosshairSyncing = false
    const getCrosshairSeed = (pane: PaneChart, time: Time): { series: ISeriesApi<"Line">; value: number } | null => {
      if (typeof time !== "number") return null
      for (const spec of pane.specs) {
        if (hiddenRef.current.has(spec.key)) continue
        const series = pane.seriesByKey.get(spec.key)
        const value = getNearestValue(pane.rawByKey.get(spec.key), time)
        if (series && value !== null) return { series, value }
      }
      return { series: pane.anchorSeries, value: 0 }
    }
    const onCrosshair = (sourceIndex: number) => (param: MouseEventParams) => {
      if (crosshairSyncing) return
      crosshairSyncing = true
      try {
        if (!param.time || typeof param.time !== "number" || !param.point) {
          setHoverState((previous) => (previous === null ? previous : null))
          for (let index = 0; index < panes.length; index += 1) {
            if (index === sourceIndex) continue
            panes[index].chart.clearCrosshairPosition()
          }
          return
        }
        const nextHoverState = {
          time: param.time,
          x: param.point.x,
        }
        setHoverState((previous) => {
          if (previous && previous.time === nextHoverState.time && previous.x === nextHoverState.x) return previous
          return nextHoverState
        })
        for (let index = 0; index < panes.length; index += 1) {
          if (index === sourceIndex) continue
          const seed = getCrosshairSeed(panes[index], param.time)
          if (seed) {
            panes[index].chart.setCrosshairPosition(seed.value, param.time, seed.series)
          } else {
            panes[index].chart.clearCrosshairPosition()
          }
        }
      } finally {
        crosshairSyncing = false
      }
    }
    panes.forEach((pane, index) => {
      pane.chart.subscribeCrosshairMove(onCrosshair(index))
    })

    return () => {
      chartsRef.current = []
      for (const pane of panes) pane.chart.remove()
    }
  }, [data, isCompact, renderedGroups, renderedSeriesCount, resolvedTheme, timeline])

  useEffect(() => {
    for (const pane of chartsRef.current) {
      for (const spec of pane.specs) {
        pane.seriesByKey.get(spec.key)?.applyOptions({ visible: !hidden.has(spec.key) })
      }
    }
  }, [hidden])

  const toggle = (key: string) =>
    setHidden((previous) => {
      const next = new Set(previous)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })

  const summaries = useMemo(() => {
    const out = new Map<string, { first: number; last: number; pct: number }>()
    if (!data) return out
    for (const group of renderedGroups) {
      for (const series of group.specs) {
        const summary = summarize(series.data)
        if (summary) out.set(series.key, summary)
      }
    }
    return out
  }, [data, renderedGroups])

  const visibleSeriesCount = useMemo(() => {
    return renderedGroups.reduce(
      (count, group) =>
        count + group.specs.reduce((groupCount, spec) => groupCount + (hidden.has(spec.key) ? 0 : 1), 0),
      0,
    )
  }, [renderedGroups, hidden])
  const timeAxisLabels = useMemo(
    () => getTimeAxisLabels(timeline, isCompact, visibleLogicalRange),
    [isCompact, timeline, visibleLogicalRange],
  )
  const displaySeriesCount = Math.max(seriesCount, expectedSeriesCount ?? seriesCount)
  const isRenderingMorePanes = !!data && renderedPaneCount < groups.length
  const pendingSeriesCount = loading || isRenderingMorePanes ? Math.max(0, displaySeriesCount - renderedSeriesCount) : 0
  const pendingPaneCount = Math.min(MAX_PENDING_PANE_PLACEHOLDERS, Math.ceil(pendingSeriesCount / maxSeriesPerPane))

  const hoverPaneTooltips = useMemo<HoverPaneTooltip[]>(() => {
    const grid = gridRef.current
    if (!hoverState || !grid) return []

    const gridRect = grid.getBoundingClientRect()
    const tooltipWidth = Math.min(isCompact ? 260 : 340, Math.max(180, gridRect.width - 8))
    const hoverTime = formatHoverTime(hoverState.time)

    return chartsRef.current.flatMap((pane) => {
      const items: HoverPaneTooltipItem[] = pane.specs
        .filter((spec) => !hidden.has(spec.key))
        .map((spec) => {
          const value = getNearestValue(pane.rawByKey.get(spec.key), hoverState.time)
          return {
            key: spec.key,
            order: spec.order,
            label: spec.label,
            color: spec.color,
            time: hoverTime,
            value: value === null ? "—" : formatRaw(value, spec.unit),
          }
        })

      if (items.length === 0) return []

      const paneRect = pane.containerEl.getBoundingClientRect()
      const paneLeft = paneRect.left - gridRect.left
      const left = paneLeft + Math.min(Math.max(hoverState.x + 8, 4), Math.max(4, paneRect.width - tooltipWidth - 4))
      return [
        {
          key: pane.paneIndex,
          left,
          top: Math.max(0, paneRect.top - gridRect.top + 2),
          width: tooltipWidth,
          items,
        },
      ]
    })
  }, [hidden, hoverState, isCompact])

  return (
    <Card ref={cardRef} data-history-compare className={cn("gap-1 py-1.5", className)}>
      <CardHeader className="px-2.5 pb-0">
        <div className="grid h-5 grid-cols-[minmax(0,1fr)_7.75rem] items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <div className="flex h-5 min-w-0 items-center gap-1">
            <CardTitle data-history-title className="h-4 max-w-full truncate text-xs leading-4">
              {title}
            </CardTitle>
            <InfoPopover ariaLabel={title} title={title} description={infoDescription} source={infoSource} />
          </div>
          {data && seriesCount > 0 && (
            <span className="h-4 w-[7.75rem] overflow-hidden truncate text-right text-[9px] leading-4 text-muted-foreground sm:w-36">
              {visibleSeriesCount}/{totalSeriesCount} {seriesCountLabel}{pageCount > 1 ? ` · 第 ${safePage + 1}/${pageCount} 页` : ""}
              {loading && (
                <span className="ml-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/60" />
              )}
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-2.5 pt-0">
        {error ? (
          <p className="py-12 text-center text-xs text-destructive">{error}</p>
        ) : loading && (!data || seriesCount === 0 || timeline.length === 0) ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              {loadingLabel}
            </div>
            <div className="relative flex flex-col gap-px sm:gap-0.5">
              {Array.from(
                {
                  length: Math.max(
                    1,
                    Math.ceil(Math.min(displaySeriesCount || maxSeriesPerPane * 3, maxSeriesPerPane * 6) / maxSeriesPerPane),
                  ),
                },
                (_, index) => (
                  <HistoryPaneLoading
                    key={index}
                    paneIndex={index}
                    seriesCount={Math.min(maxSeriesPerPane, Math.max(1, displaySeriesCount - index * maxSeriesPerPane))}
                    maxSeriesPerPane={maxSeriesPerPane}
                    loadingLabel={loadingLabel}
                  />
                ),
              )}
            </div>
          </div>
        ) : !data || seriesCount === 0 || timeline.length === 0 ? (
          <p className="py-12 text-center text-xs text-muted-foreground">{noDataLabel}</p>
        ) : (
          <div className="relative flex min-w-0 gap-2">
          {showFilterPanel && <GroupFilterPanel
            catalog={groupCatalog}
            active={activeGroups}
            hidden={hidden}
            expanded={expandedGroups}
            sortMode={sortMode}
            hasCorr={correlationByKey.size > 0}
            onToggleGroup={(key) => setEnabledGroups((prev) => { const next = new Set(prev ?? groupCatalog.map((g) => g.key)); if (next.has(key)) next.delete(key); else next.add(key); return next })}
            onToggleSeries={(key) => setHidden((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })}
            onToggleExpand={(key) => setExpandedGroups((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })}
            onAll={() => { setEnabledGroups(null); setHidden(new Set()) }}
            onNone={() => setEnabledGroups(new Set())}
            onSortMode={setSortMode}
            pinned={pinned}
            width={panelWidth}
            onResize={setPanelWidth}
            onPin={(key) => setPinned((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))}
            onMove={(key, dir) => setPinned((prev) => { const i = prev.indexOf(key); const j = i + dir; if (i < 0 || j < 0 || j >= prev.length) return prev; const next = [...prev]; ;[next[i], next[j]] = [next[j], next[i]]; return next })}
            onLocate={scrollToGroup}
            open={filterOpen}
            onOpenChange={setFilterOpen}
          />}
          <div className="min-w-0 flex-1">
          <Pager page={safePage} pageCount={pageCount} panesPerPage={panesPerPage} onPage={setPage} onPanesPerPage={setPanesPerPage} paneCount={allPanes.length} />
          <div
            ref={gridRef}
            className={cn(
              "relative grid grid-cols-1 gap-px sm:gap-0.5",
              maxSeriesPerPane === 1 && !isCompact && "grid-cols-2 gap-x-6 sm:gap-x-6",
            )}
          >
            {renderedGroups.map((group) => (
              <section
                key={group.paneIndex}
                data-history-group={group.key}
                data-history-group-root={group.sourceKey}
                className="border-t border-border/50 pt-px first:border-t-0 first:pt-0 sm:pt-0.5"
              >
                {group.label && (
                  <div className="mb-px h-3 overflow-hidden truncate text-[8px] font-semibold leading-3 text-muted-foreground sm:text-[9px]">
                    {group.label}
                  </div>
                )}
                <div
                  data-history-pane-legend
                  className={cn(
                    "mb-px grid grid-cols-1 items-center gap-x-1.5 gap-y-1 sm:gap-y-px",
                    group.specs.length > 1 && "sm:grid-cols-2",
                  )}
                >
                  {group.specs.map((spec) => {
                    const summary = summaries.get(spec.key)
                    const liveValue = summary?.last
                    const livePct = summary?.pct
                    const isHidden = hidden.has(spec.key)
                    const pctTone =
                      livePct === undefined
                        ? "text-muted-foreground"
                        : livePct >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-red-600 dark:text-red-400"
                    return (
                      <div
                        key={spec.key}
                        data-history-series-key={spec.key}
                        data-history-series-order={spec.order}
                        className="flex min-w-0 items-center gap-0.5 sm:gap-1"
                      >
                        <button
                          type="button"
                          onClick={() => toggle(spec.key)}
                          aria-pressed={!isHidden}
                          className={cn(
                            "inline-flex h-3.5 min-w-0 flex-1 items-center gap-1 text-left tabular-nums transition-opacity hover:text-foreground sm:gap-1.5",
                            isHidden ? "opacity-35" : "opacity-100",
                          )}
                        >
                          <span className="w-[1.35rem] shrink-0 text-[8px] font-semibold leading-none text-muted-foreground sm:w-[1.55rem] sm:text-[9px]">
                            {spec.order ? `#${String(spec.order).padStart(2, "0")}` : ""}
                          </span>
                          <span
                            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ background: spec.color }}
                          />
                          <span className="min-w-0 max-w-[13rem] truncate text-[9px] font-medium leading-none sm:text-[10px]" title={spec.label}>
                            {spec.label}
                          </span>
                          <span className="inline-flex h-3 w-3 shrink-0 items-center justify-center">
                            {spec.info && (
                              <InfoPopover
                                ariaLabel={spec.info.title ?? spec.label}
                                title={spec.info.title ?? spec.label}
                                description={spec.info.description}
                                source={spec.info.source}
                                className="h-3 w-3"
                                iconClassName="h-2.5 w-2.5"
                                triggerAs="span"
                              />
                            )}
                          </span>
                          <span className="w-[4.1rem] shrink-0 overflow-hidden truncate text-right text-[8px] font-semibold leading-none sm:w-[4.5rem] sm:text-[10px]">
                            {liveValue !== undefined ? formatRaw(liveValue, spec.unit) : "—"}
                          </span>
                          <span className={cn("w-[2.8rem] shrink-0 overflow-hidden truncate text-right text-[8px] leading-none sm:w-[3.2rem] sm:text-[9px]", pctTone)}>
                            {livePct !== undefined ? formatPct(livePct) : ""}
                          </span>
                        </button>
                      </div>
                    )
                  })}
                </div>
                <div
                  data-pane={group.paneIndex}
                  className={cn(
                    "w-full",
                    group.specs.length > 2 ? "h-[96px] sm:h-[96px]" : "h-[62px] sm:h-[62px]",
                  )}
                />
                <div
                  data-history-time-axis
                  aria-hidden="true"
                  className="h-3.5 w-full pt-px sm:h-4"
                  style={{ paddingRight: isCompact ? 52 : 84 }}
                >
                  <div className="relative h-full border-t border-slate-500/45 dark:border-slate-400/35">
                    {timeAxisLabels.map((label) => (
                      <span
                        key={label.key}
                        data-history-time-label
                        className={cn(
                          "absolute top-0.5 whitespace-nowrap text-[9px] font-semibold leading-3 text-slate-700 dark:text-slate-200 sm:text-[10px]",
                          label.align === "center" && "-translate-x-1/2",
                          label.align === "end" && "-translate-x-full",
                        )}
                        style={{ left: `${label.positionPct}%` }}
                      >
                        {label.label}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
            ))}
            {Array.from({ length: pendingPaneCount }, (_, index) => {
              const loadedBeforePane = renderedSeriesCount + index * maxSeriesPerPane
              return (
                <HistoryPaneLoading
                  key={`loading-${index}`}
                  paneIndex={renderedPaneCount + index}
                  seriesCount={Math.min(maxSeriesPerPane, Math.max(1, displaySeriesCount - loadedBeforePane))}
                  maxSeriesPerPane={maxSeriesPerPane}
                  loadingLabel={loadingLabel}
                />
              )
            })}
            {isRenderingMorePanes && <div ref={loadMoreRef} className="h-px" aria-hidden="true" />}
            {hoverPaneTooltips.map((tooltip) => (
              <div
                key={tooltip.key}
                data-history-hover-tooltip
                data-history-hover-pane={tooltip.key}
                className="pointer-events-none absolute z-20 px-1.5 py-1 text-[9px] text-foreground [text-shadow:0_0_4px_var(--background),0_1px_2px_var(--background)] sm:text-[10px]"
                style={{ left: tooltip.left, top: tooltip.top, width: tooltip.width }}
              >
                <div className="space-y-px">
                  {tooltip.items.map((item) => (
                    <div
                      key={item.key}
                      data-history-hover-item
                      className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1"
                    >
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
                      <span className="truncate font-semibold tabular-nums">
                        {item.order ? `#${String(item.order).padStart(2, "0")} ` : ""}{item.label}:{item.value}
                      </span>
                      <span className="shrink-0 text-muted-foreground tabular-nums">{item.time}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {pageCount > 1 && <Pager page={safePage} pageCount={pageCount} panesPerPage={panesPerPage} onPage={setPage} onPanesPerPage={setPanesPerPage} paneCount={allPanes.length} />}
          </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
