"use client"

import type { PriceLevel } from "@/lib/board/crypto/overview"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { formatUsd } from "./format"

/** Reference prices sorted high to low, with spot slotted in between resistance above and support below. */
export function PriceLadder({ price, levels }: { price: number; levels: PriceLevel[] }) {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const rows = [...levels.map((level) => ({ ...level, spot: false })), { id: "spot", name: { zh: "现价", en: "Spot" }, value: price, spot: true }]
    .sort((a, b) => b.value - a.value)
  return (
    <div className="min-w-0 lg:border-l lg:pl-6">
      <h3 className="text-sm font-medium">{zh ? "关键价位阶梯" : "Price ladder"}</h3>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {zh ? "上方多为压力，下方多为支撑。百分比为距现价的距离。" : "Levels above tend to resist and levels below tend to support. Percentages are the distance from spot."}
      </p>
      <ol className="mt-3">
        {rows.map((row) => (
          <li
            key={row.id}
            className={cn("flex items-baseline justify-between gap-3 border-t py-2 text-sm", row.spot && "-mx-2 rounded-md border-transparent bg-foreground px-2 font-semibold text-background")}
          >
            <span className="min-w-0">{row.name[locale]}</span>
            <span className="shrink-0 text-right tabular-nums">
              {formatUsd(row.value)}
              {!row.spot && (
                <span className="ml-2 inline-block w-12 text-xs text-muted-foreground">
                  {`${row.value > price ? "+" : ""}${((row.value / price - 1) * 100).toFixed(0)}%`}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
