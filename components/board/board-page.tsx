"use client"

import type { ReactNode } from "react"

import { DashboardFrame } from "@/components/page-frame"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BOARDS, type BoardId } from "@/lib/board/registry"
import type { LocalizedText } from "@/lib/board/types"
import { useI18n } from "@/lib/i18n"

import { BoardView } from "./board-view"

const TITLES: Record<BoardId, { title: LocalizedText; subtitle: LocalizedText; workspace: LocalizedText }> = {
  crypto: {
    title: { zh: "比特币信号面板", en: "Bitcoin signal board" },
    subtitle: {
      zh: "{count} 项指标，分 {groups} 组回答同一个问题：现在的风险与回报如何。点任意卡片查看历史、原理和用法。",
      en: "{count} metrics in {groups} groups, all answering one question: what is the balance of risk and reward now? Open any card for its history, logic and use.",
    },
    workspace: { zh: "交易工作台（全部币种）", en: "Trading desk (all coins)" },
  },
  stock: {
    title: { zh: "美股信号面板", en: "US equity signal board" },
    subtitle: {
      zh: "{count} 项指标，分 {groups} 组：趋势、广度、信用、利率、波动与估值。点任意卡片查看历史、原理和用法。",
      en: "{count} metrics in {groups} groups: trend, breadth, credit, rates, volatility and valuation. Open any card for its history, logic and use.",
    },
    workspace: { zh: "行情与全部曲线", en: "Quotes and all curves" },
  },
  macro: {
    title: { zh: "宏观信号面板", en: "Macro signal board" },
    subtitle: {
      zh: "{count} 项指标，分 {groups} 组，从增长、通胀到流动性。评分越高，对风险资产越友好。点任意卡片查看历史、原理和用法。",
      en: "{count} metrics in {groups} groups, from growth and inflation to liquidity. Higher scores favour risk assets. Open any card for its history, logic and use.",
    },
    workspace: { zh: "全部曲线（含中国）", en: "All curves (incl. China)" },
  },
}

/** Signal board first; the page's existing dashboard stays one tab away and mounts only when opened. */
export function BoardPage({ board, children }: { board: BoardId; children: ReactNode }) {
  const { locale } = useI18n()
  const copy = TITLES[board]
  const { metrics, pillars } = BOARDS[board]
  const subtitle = copy.subtitle[locale].replace("{count}", String(metrics.length)).replace("{groups}", String(pillars.length))

  return (
    <Tabs defaultValue="board" className="gap-0">
      <div className="container mx-auto px-3 pt-4 sm:px-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-3xl">
            <h1 className="text-2xl font-bold tracking-tight">{copy.title[locale]}</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
          </div>
          <TabsList className="h-auto">
            <TabsTrigger value="board" className="min-h-9 px-3">{locale === "zh" ? "信号面板" : "Signal board"}</TabsTrigger>
            <TabsTrigger value="workspace" className="min-h-9 px-3">{copy.workspace[locale]}</TabsTrigger>
          </TabsList>
        </div>
      </div>
      <TabsContent value="board">
        <DashboardFrame mainClassName="px-3 sm:px-4">
          <BoardView board={board} />
        </DashboardFrame>
      </TabsContent>
      <TabsContent value="workspace">{children}</TabsContent>
    </Tabs>
  )
}
