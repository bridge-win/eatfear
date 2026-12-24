"use client"

import { CheckCircle2, Circle } from "lucide-react"

import type { MetricDefinition, MetricReading } from "@/lib/board/types"
import { useI18n } from "@/lib/i18n"

import { formatValue } from "./format"

interface CycleChecklistProps {
  metrics: MetricDefinition[]
  readings: Map<string, MetricReading>
  onOpen: (definition: MetricDefinition) => void
}

/** Published bottom and top thresholds side by side; peak-only lists stayed silent at the 2025 high. */
export function CycleChecklist({ metrics, readings, onOpen }: CycleChecklistProps) {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const rows = metrics.flatMap((definition) => {
    const reading = readings.get(definition.id)
    if (definition.axis !== "valuation" || !definition.reference || !reading) return []
    const { bottom, top } = definition.reference
    return [{
      definition,
      reading,
      bottom,
      top,
      atBottom: bottom !== undefined && reading.value <= bottom,
      atTop: top !== undefined && reading.value >= top,
    }]
  })
  if (rows.length === 0) return null
  const count = (key: "bottom" | "top", hit: "atBottom" | "atTop") =>
    `${rows.filter((row) => row[hit]).length} / ${rows.filter((row) => row[key] !== undefined).length}`

  const threshold = (definition: MetricDefinition, value: number | undefined, hit: boolean, sign: string) =>
    value === undefined ? (
      <span className="text-muted-foreground">–</span>
    ) : (
      <span className="inline-flex items-center justify-end gap-1.5">
        {hit ? <CheckCircle2 className="size-4 text-board-cool" aria-label={zh ? "已触发" : "Triggered"} /> : <Circle className="size-4 text-border" aria-hidden />}
        {sign} {formatValue(value, definition.unit, Math.min(definition.digits, 2))}
      </span>
    )

  return (
    <section id="cycle-checklist" aria-labelledby="checklist-title" className="scroll-mt-32 rounded-xl border bg-card p-4 sm:p-5">
      <h2 id="checklist-title" className="text-lg font-semibold">{zh ? "周期顶底清单" : "Cycle top and bottom checklist"}</h2>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        {zh
          ? `公开常用阈值：底部条件已触发 ${count("bottom", "atBottom")}，顶部条件已触发 ${count("top", "atTop")}。这些阈值来自早期周期，2025 年高点时顶部条件一个都没有触发，请结合上面的分位一起看。`
          : `Widely published thresholds: ${count("bottom", "atBottom")} bottom conditions and ${count("top", "atTop")} top conditions are met. They come from early cycles, and not one of the top conditions fired at the 2025 high, so read them with the ranks above.`}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[22rem] text-sm tabular-nums">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="py-1.5 text-left font-normal">{zh ? "指标" : "Metric"}</th>
              <th scope="col" className="px-2 text-right font-normal">{zh ? "当前" : "Now"}</th>
              <th scope="col" className="px-2 text-right font-normal">{zh ? "底部参考" : "Bottom"}</th>
              <th scope="col" className="pl-2 text-right font-normal">{zh ? "顶部参考" : "Top"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ definition, reading, bottom, top, atBottom, atTop }) => (
              <tr key={definition.id} className="border-t">
                <th scope="row" className="py-1 text-left font-normal">
                  <button type="button" onClick={() => onOpen(definition)} className="min-h-8 text-left underline-offset-4 hover:underline">
                    {definition.name[locale]}
                  </button>
                </th>
                <td className="px-2 text-right font-medium">{formatValue(reading.value, definition.unit, definition.digits)}</td>
                <td className="px-2 text-right">{threshold(definition, bottom, atBottom, "≤")}</td>
                <td className="pl-2 text-right">{threshold(definition, top, atTop, "≥")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
