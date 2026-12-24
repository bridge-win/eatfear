"use client"

import {
  ColorType, CrosshairMode, LineSeries, LineStyle, PriceScaleMode, createChart, type UTCTimestamp,
} from "lightweight-charts"
import { useTheme } from "next-themes"
import { useEffect, useRef } from "react"

import type { Point } from "@/lib/board/types"

export interface ChartLine {
  label: string
  points: Point[]
  color?: "cool" | "warm" | "ink"
}

export interface ChartPane {
  lines: ChartLine[]
  /** Relative height. */
  weight: number
  log?: boolean
  format: (value: number) => string
  references?: { value: number; label: string }[]
}

/** The canvas renderer cannot resolve CSS variables or oklch colours. */
const THEME = {
  light: { cool: "#257de0", warm: "#f47230", ink: "#3f3f46", text: "#52525b", grid: "#ececee", reference: "#a1a1aa" },
  dark: { cool: "#338ced", warm: "#e76624", ink: "#d4d4d8", text: "#a1a1aa", grid: "#222226", reference: "#71717a" },
}

/** Stacked panes on one time axis: each unit keeps its own scale without a dual-axis plot. */
export function BoardChart({ panes, height, label }: { panes: ChartPane[]; height: number; label: string }) {
  const container = useRef<HTMLDivElement>(null)
  const { resolvedTheme } = useTheme()

  useEffect(() => {
    if (!container.current) return
    const theme = THEME[resolvedTheme === "light" ? "light" : "dark"]
    const chart = createChart(container.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: theme.text,
        fontSize: 11,
        attributionLogo: false,
        panes: { separatorColor: theme.grid, enableResize: false },
      },
      grid: { vertLines: { visible: false }, horzLines: { color: theme.grid } },
      crosshair: { mode: CrosshairMode.Magnet },
      rightPriceScale: { borderVisible: false },
      // The default minimum spacing would crop long histories on narrow screens.
      timeScale: { borderVisible: false, rightOffset: 2, minBarSpacing: 0.02 },
      handleScroll: { mouseWheel: false, vertTouchDrag: false },
      handleScale: { mouseWheel: false },
    })
    panes.forEach((pane, paneIndex) => {
      pane.lines.forEach((line, lineIndex) => {
        const series = chart.addSeries(
          LineSeries,
          {
            color: theme[line.color ?? "cool"],
            lineWidth: 2,
            title: pane.lines.length > 1 ? line.label : "",
            priceLineVisible: false,
            priceFormat: { type: "custom", formatter: pane.format, minMove: 0.0001 },
          },
          paneIndex,
        )
        series.setData(line.points.map(({ time, value }) => ({ time: (time / 1_000) as UTCTimestamp, value })))
        if (lineIndex > 0) return
        for (const reference of pane.references ?? []) {
          series.createPriceLine({
            price: reference.value,
            title: reference.label,
            color: theme.reference,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
          })
        }
      })
      const mode = pane.log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal
      chart.priceScale("right", paneIndex).applyOptions({ mode })
    })
    chart.panes().forEach((pane, index) => pane.setStretchFactor(panes[index].weight))
    chart.timeScale().fitContent()
    return () => chart.remove()
  }, [panes, resolvedTheme])

  return <div ref={container} role="img" aria-label={label} style={{ height }} className="w-full" />
}
