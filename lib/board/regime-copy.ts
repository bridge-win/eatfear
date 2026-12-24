import type { RegimeId } from "./regime.ts"
import type { LocalizedText } from "./types.ts"

export const REGIME_COPY: Record<RegimeId, { name: LocalizedText; meaning: LocalizedText }> = {
  cheap_tailwind: {
    name: { zh: "便宜，且正在转强", en: "Cheap and strengthening" },
    meaning: {
      zh: "估值低于近四年中位，动量与资金也已转正。历史上这是回报最好、途中回撤最小的组合，出现时间也最短。",
      en: "Valuation sits below its four-year midpoint, and momentum and capital flows have turned up. This has been the best mix historically, with the smallest drawdowns, and the rarest.",
    },
  },
  cheap_headwind: {
    name: { zh: "便宜，但仍在走弱", en: "Cheap but still weakening" },
    meaning: {
      zh: "估值已低，趋势与资金还没跟上。历史上持有一年多数盈利，但未来三个月接近抛硬币，途中常有更低价。更适合分批，而不是一次买满。",
      en: "Valuation is low, but trend and flows have not turned. Holding for a year has usually paid, while the next three months were close to a coin toss with lower prices on the way. It suits staged buying more than one large entry.",
    },
  },
  rich_tailwind: {
    name: { zh: "偏贵，但趋势仍在", en: "Expensive but still rising" },
    meaning: {
      zh: "价格高于近四年中位，动量仍在支撑。趋势可以延续很久，但回报空间变小，应事先定好退出条件。",
      en: "Price is above its four-year midpoint and momentum still supports it. Trends can run for a long time, but the payoff is thinner, so set exit rules in advance.",
    },
  },
  rich_headwind: {
    name: { zh: "偏贵，且正在走弱", en: "Expensive and weakening" },
    meaning: {
      zh: "估值偏高而动量与资金转负。历史上这是最差的组合，应优先控制仓位与杠杆。",
      en: "Valuation is high while momentum and flows have turned down. This has been the worst mix historically, so position size and leverage come first.",
    },
  },
}
