"use client"

import { Search } from "lucide-react"
import { useMemo, useState } from "react"

import { Input } from "@/components/ui/input"
import type { CryptoOverview } from "@/lib/board/crypto/overview"
import { BOARDS, type BoardId } from "@/lib/board/registry"
import type { LocalizedText } from "@/lib/board/types"
import { jsonFetcher, usePersistentSWR } from "@/lib/client-persistence"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { EvidenceTable } from "./regime-panel"

const STEPS: { title: LocalizedText; body: LocalizedText }[] = [
  {
    title: { zh: "先看估值：值不值得承担风险", en: "Start with valuation: is the risk worth taking?" },
    body: {
      zh: "估值决定长期回报空间，不决定时机。便宜可以更便宜，所以它只回答“该不该开始关注”。",
      en: "Valuation sets the long-term payoff and says nothing about timing. Cheap can get cheaper, so it only answers whether to pay attention.",
    },
  },
  {
    title: { zh: "再看顺风：趋势、链上、资金、宏观是否配合", en: "Then the tailwind: do trend, chain, flows and macro agree?" },
    body: {
      zh: "便宜且转强，历史表现远好于便宜但仍走弱。多组同时改善，比单个指标突破更可信。",
      en: "Cheap and strengthening has done far better than cheap and still falling. Several groups improving together beats one metric breaking out.",
    },
  },
  {
    title: { zh: "用杠杆、波动和情绪决定节奏", en: "Let leverage, volatility and mood set the pace" },
    body: {
      zh: "多头拥挤时放慢买入；波动翻倍时仓位减半；极度恐惧时分批，而不是一次买满。",
      en: "Slow down when longs are crowded. Halve position size when volatility doubles. In extreme fear, buy in stages.",
    },
  },
  {
    title: { zh: "写下什么会证明你错了", en: "Write down what would prove you wrong" },
    body: {
      zh: "下单前先定好失效条件与最大亏损。面板给出的是概率，不是答案。",
      en: "Set the invalidation point and the largest loss before entering. The board gives odds, not answers.",
    },
  },
]

const RULES: LocalizedText[] = [
  {
    zh: "用分位，不用固定阈值。比特币每轮周期的振幅都在缩小：MVRV 的周期高点从 7.7 降到 4.7、4.0，再到 2.8。照搬旧阈值会一直等不到信号。比特币与自身近 4 年比较，美股与宏观与近 10 年比较。",
    en: "Ranks, not fixed thresholds. Bitcoin's swings shrink every cycle: peak MVRV went from 7.7 to 4.7, 4.0 and then 2.8, so old thresholds never fire. Bitcoin is ranked against its last 4 years, equities and macro against 10.",
  },
  {
    zh: "不偷看未来。历史上每一天的分位和拟合，只使用当天之前的数据。",
    en: "No hindsight. Every historical rank and fit uses only data available on that day.",
  },
  {
    zh: "总评分事先固定。估值取 MVRV、Mayer、200 周均线、Puell 与幂律偏离；顺风取 4 周与 90 天动量、均线比、已实现市值变化与活跃地址动量。全部等权，没有为提高回测结果而调参。",
    en: "The headline score was fixed in advance. Valuation uses MVRV, Mayer, the 200-week average, Puell and power-law deviation. Tailwind uses 4-week and 90-day momentum, the average cross, realized cap change and address momentum. All weights are equal and none were tuned to the results.",
  },
  {
    zh: "同类指标不重复计票。NUPL 与 MVRV 是同一信息，所以总评分只取其一。",
    en: "No double counting. NUPL and MVRV carry the same information, so only one enters the headline score.",
  },
  {
    zh: "缺数据就说明。数据源失效时会列出名称，不用旧值或估计值冒充。",
    en: "Gaps are shown. When a source fails, the metric is listed as missing and never filled with an estimate.",
  },
]

const BOARD_TABS: { id: BoardId; name: LocalizedText }[] = [
  { id: "crypto", name: { zh: "比特币", en: "Bitcoin" } },
  { id: "stock", name: { zh: "美股", en: "US equities" } },
  { id: "macro", name: { zh: "宏观", en: "Macro" } },
]

function MetricDictionary() {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const [board, setBoard] = useState<BoardId>("crypto")
  const [query, setQuery] = useState("")
  const needle = query.trim().toLowerCase()
  const groups = useMemo(
    () =>
      BOARDS[board].pillars
        .map((pillar) => ({
          pillar,
          metrics: BOARDS[board].metrics.filter(
            (metric) =>
              metric.pillar === pillar.id &&
              [metric.name.zh, metric.name.en, metric.principle[locale], metric.source].join(" ").toLowerCase().includes(needle),
          ),
        }))
        .filter((group) => group.metrics.length > 0),
    [board, locale, needle],
  )

  return (
    <section aria-labelledby="dictionary-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="dictionary-title" className="text-xl font-semibold tracking-tight">{zh ? "指标词典" : "Metric dictionary"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{zh ? "每项指标的原理、用法、公式与来源，与面板使用同一份定义。" : "Logic, use, formula and source for each metric, from the same definitions the boards run on."}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex gap-1 rounded-lg bg-muted p-1">
            {BOARD_TABS.map(({ id, name }) => (
              <button
                key={id}
                type="button"
                aria-pressed={board === id}
                onClick={() => setBoard(id)}
                className={cn("min-h-8 rounded-md px-3 text-sm", board === id ? "bg-background font-medium shadow-xs" : "text-muted-foreground")}
              >
                {name[locale]}
              </button>
            ))}
          </div>
          <label className="relative">
            <span className="sr-only">{zh ? "搜索指标" : "Search metrics"}</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={zh ? "搜索指标" : "Search metrics"} className="h-10 w-48 pl-8" />
          </label>
        </div>
      </div>
      {groups.length === 0 && <p className="rounded-lg border p-4 text-sm text-muted-foreground">{zh ? "没有匹配的指标，换个关键词试试。" : "No metric matches. Try another word."}</p>}
      {groups.map(({ pillar, metrics }) => (
        <div key={pillar.id}>
          <h3 className="text-base font-semibold">{pillar.name[locale]}</h3>
          <div className="mt-2 divide-y rounded-lg border bg-card">
            {metrics.map((metric) => (
              <details key={metric.id} open={needle.length > 0} className="group px-3">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm">
                  <span className="font-medium">{metric.name[locale]}</span>
                  <span className="text-right text-xs text-muted-foreground">{metric.source}</span>
                </summary>
                <div className="max-w-prose space-y-2 pb-4 text-sm leading-relaxed text-muted-foreground">
                  <p>{metric.principle[locale]}</p>
                  <p>{metric.usage[locale]}</p>
                  <p className="break-words font-mono text-xs">{metric.formula}</p>
                  <a href={metric.sourceUrl} target="_blank" rel="noreferrer" className="text-xs underline underline-offset-4">{metric.source}</a>
                </div>
              </details>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}

export function BoardMethodology() {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const { data: overview } = usePersistentSWR<CryptoOverview>("board:crypto:overview", "/api/board/crypto/overview", jsonFetcher)

  return (
    <div className="space-y-10">
      <header className="max-w-3xl">
        <h1 className="text-2xl font-bold tracking-tight">{zh ? "方法论：怎么读这些面板" : "Method: how to read the boards"}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {zh
            ? "每个面板只回答两个问题：现在便宜还是贵，环境在帮忙还是拖累。其余指标用来确认、反驳或控制节奏。"
            : "Each board answers two questions: is the asset cheap or expensive, and is the environment helping or hurting? Everything else confirms, contradicts or sets the pace."}
        </p>
      </header>

      <ol className="grid gap-4 sm:grid-cols-2">
        {STEPS.map((step, index) => (
          <li key={step.title.en} className="rounded-xl border bg-card p-4">
            <p className="text-sm font-semibold"><span className="mr-2 tabular-nums text-muted-foreground">{index + 1}</span>{step.title[locale]}</p>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.body[locale]}</p>
          </li>
        ))}
      </ol>

      <section aria-labelledby="rules-title" className="max-w-3xl">
        <h2 id="rules-title" className="text-xl font-semibold tracking-tight">{zh ? "评分怎么算" : "How scores are built"}</h2>
        <ul className="mt-3 list-disc space-y-3 pl-5 text-sm leading-relaxed text-muted-foreground marker:text-border">
          {RULES.map((rule) => <li key={rule.en}>{rule[locale]}</li>)}
        </ul>
      </section>

      {overview && (
        <section aria-labelledby="record-title">
          <h2 id="record-title" className="text-xl font-semibold tracking-tight">{zh ? "比特币四种状态的历史记录" : "Track record of the four Bitcoin states"}</h2>
          <p className="mt-1 mb-3 max-w-prose text-sm leading-relaxed text-muted-foreground">
            {zh
              ? "同一状态内的日期高度重叠，真正独立的次数很少，且只覆盖不到三轮周期。请把它当作参照，不要当作保证。"
              : "Days inside one state overlap heavily, separate visits are few and the sample covers fewer than three cycles. Treat it as context, not a promise."}
          </p>
          <EvidenceTable overview={overview} />
        </section>
      )}

      <MetricDictionary />
    </div>
  )
}
