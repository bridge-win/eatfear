"use client"

import { useMemo, useState } from "react"

import { pillarAxis } from "@/lib/board/build"
import type { CryptoOverview } from "@/lib/board/crypto/overview"
import { BOARDS, metricsOf, type BoardId } from "@/lib/board/registry"
import type { MetricDefinition } from "@/lib/board/types"
import { jsonFetcher, usePersistentSWR } from "@/lib/client-persistence"
import { useI18n } from "@/lib/i18n"

import { CycleChecklist } from "./cycle-checklist"
import { scoreColor, scoreLabel } from "./format"
import { MetricDetail } from "./metric-detail"
import { PillarSection } from "./pillar-section"
import { RegimePanel } from "./regime-panel"
import { useBoard, type PillarState } from "./use-board"

function PillarNav({ board, pillars }: { board: BoardId; pillars: PillarState[] }) {
  const { locale } = useI18n()
  return (
    <nav
      aria-label={locale === "zh" ? "指标分组" : "Metric groups"}
      className="sticky top-14 z-30 -mx-3 overflow-x-auto border-b bg-background/95 px-3 py-2 backdrop-blur sm:-mx-4 sm:px-4"
    >
      <ul className="flex w-max gap-1.5">
        {pillars.map(({ definition, score }) => {
          const axis = pillarAxis(metricsOf(board, definition.id))
          return (
            <li key={definition.id}>
              <a href={`#pillar-${definition.id}`} className="flex min-h-10 items-center gap-2 rounded-lg border bg-card px-3 text-sm hover:border-foreground/25">
                <span className="size-2 rounded-full" style={{ background: scoreColor(axis, score) }} />
                <span>{definition.name[locale]}</span>
                {score !== null && <span className="text-xs text-muted-foreground">{scoreLabel(axis, score, locale)}</span>}
              </a>
            </li>
          )
        })}
        {board === "crypto" && (
          <li>
            <a href="#cycle-checklist" className="flex min-h-10 items-center rounded-lg border bg-card px-3 text-sm hover:border-foreground/25">
              {locale === "zh" ? "顶底清单" : "Top/bottom checklist"}
            </a>
          </li>
        )}
      </ul>
    </nav>
  )
}

/** Coin Metrics' community licence requires attribution; every other provider gets the same credit. */
function SourceCredits({ board }: { board: BoardId }) {
  const { locale } = useI18n()
  const zh = locale === "zh"
  const sources = [...new Set(BOARDS[board].metrics.flatMap((metric) => metric.source.split(" + ")))].filter((name) => name !== "model")
  return (
    <p className="border-t pt-4 text-xs leading-relaxed text-muted-foreground">
      {zh ? "数据来源：" : "Data: "}
      {sources.join(zh ? "、" : ", ")}
      {board === "crypto" && (zh ? "。Coin Metrics 社区数据采用 CC BY-NC 4.0 许可" : ". Coin Metrics community data is licensed CC BY-NC 4.0")}
      {zh ? "。数据约每 15 分钟刷新，多数链上与宏观序列每日或每周更新。内容为信息参考，不构成投资建议。" : ". Refreshed about every 15 minutes; most on-chain and macro series update daily or weekly. Information only, not investment advice."}
    </p>
  )
}

function CryptoHeadline({ overview, failed }: { overview: CryptoOverview | undefined; failed: boolean }) {
  const { locale } = useI18n()
  if (overview) return <RegimePanel overview={overview} />
  return failed ? (
    <p className="rounded-xl border p-5 text-sm text-muted-foreground">
      {locale === "zh" ? "周期总览暂时无法计算，下方各组指标不受影响。" : "The cycle overview is unavailable right now. The metric groups below still work."}
    </p>
  ) : (
    <div className="h-[44rem] animate-pulse rounded-xl border bg-muted/30" />
  )
}

export function BoardView({ board }: { board: BoardId }) {
  const { pillars, readings } = useBoard(board)
  const [selected, setSelected] = useState<MetricDefinition | null>(null)
  const isCrypto = board === "crypto"
  const { data: overview, error } = usePersistentSWR<CryptoOverview>(
    "board:crypto:overview",
    isCrypto ? "/api/board/crypto/overview" : null,
    jsonFetcher,
  )
  const price = useMemo(
    () => (isCrypto ? overview?.history.map((point) => ({ time: point.time, value: point.price })) : undefined),
    [isCrypto, overview],
  )

  return (
    <div className="space-y-6">
      {isCrypto && <CryptoHeadline overview={overview} failed={Boolean(error)} />}
      <PillarNav board={board} pillars={pillars} />
      <div className="space-y-10">
        {pillars.map((state) => (
          <PillarSection key={state.definition.id} board={board} state={state} onOpen={setSelected} />
        ))}
      </div>
      {isCrypto && <CycleChecklist metrics={BOARDS.crypto.metrics} readings={readings} onOpen={setSelected} />}
      <SourceCredits board={board} />
      <MetricDetail
        board={board}
        definition={selected}
        reading={selected ? readings.get(selected.id) : undefined}
        price={price}
        onClose={() => setSelected(null)}
      />
    </div>
  )
}
