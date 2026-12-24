import type { MetricAxis, MetricDefinition, MetricReading, MetricUnit } from "@/lib/board/types"
import type { Locale } from "@/lib/i18n"

const compactUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 })
const decimal = (digits: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** Avoids "-0.00" for tiny negatives. */
const settle = (value: number, digits: number): number => (Math.abs(value) < 0.5 / 10 ** digits ? 0 : value)

export function formatValue(raw: number, unit: MetricUnit, digits: number): string {
  const value = settle(raw, digits)
  switch (unit) {
    case "usd":
      return `$${decimal(digits).format(value)}`
    case "usdCompact":
      return compactUsd.format(value)
    case "percent":
      return `${decimal(digits).format(value)}%`
    case "btc":
      return `${decimal(0).format(value)} BTC`
    default:
      return decimal(digits).format(value)
  }
}

export const formatUsd = (value: number): string => formatValue(value, "usd", 0)

/** Level series move in percent; rates, ratios and scores move in their own unit. */
export function formatChange(reading: MetricReading, { unit, digits }: MetricDefinition): string | null {
  if (reading.change30d === null) return null
  const previous = reading.value - reading.change30d
  const relative = unit === "usd" || unit === "usdCompact" || (unit === "number" && digits === 0 && previous > 100)
  const places = relative ? 1 : Math.min(Math.max(digits, 1), 2)
  const change = settle(relative ? (reading.value / previous - 1) * 100 : reading.change30d, places)
  const text = decimal(places).format(change)
  const suffix = relative ? "%" : unit === "percent" ? " pp" : ""
  return `${change > 0 ? "+" : ""}${text}${suffix}`
}

export function formatDate(time: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-GB", {
    year: "numeric", month: "short", day: "numeric", timeZone: "UTC",
  }).format(time)
}

type Band = 0 | 1 | 2 | 3 | 4

export function scoreBand(score: number): Band {
  if (score < 10) return 0
  if (score < 30) return 1
  if (score <= 70) return 2
  return score <= 90 ? 3 : 4
}

const BAND_LABELS: Record<Exclude<MetricAxis, "context">, Record<Locale, [string, string, string, string, string]>> = {
  valuation: {
    zh: ["极便宜", "偏便宜", "中性", "偏贵", "极贵"],
    en: ["Very cheap", "Cheap", "Fair", "Expensive", "Very expensive"],
  },
  tailwind: {
    zh: ["强逆风", "逆风", "中性", "顺风", "强顺风"],
    en: ["Strong headwind", "Headwind", "Neutral", "Tailwind", "Strong tailwind"],
  },
  stress: {
    zh: ["极低", "偏低", "正常", "偏高", "极高"],
    en: ["Very low", "Low", "Normal", "High", "Extreme"],
  },
}

export function scoreLabel(axis: MetricAxis, score: number | null, locale: Locale): string {
  if (axis === "context" || score === null) return locale === "zh" ? "参考" : "Reference"
  return BAND_LABELS[axis][locale][scoreBand(score)]
}

/**
 * One colour rule on every board: blue leans in a buyer's favour (cheap, supported, calm), orange leans against.
 * Green and red are avoided because they mean opposite things in Chinese and Western markets.
 */
export function scoreColor(axis: MetricAxis, score: number | null): string {
  if (axis === "context" || score === null) return "var(--board-neutral)"
  const unfavourable = axis === "tailwind" ? 100 - score : score
  const band = scoreBand(unfavourable)
  if (band === 2) return "var(--board-neutral)"
  return band < 2 ? "var(--board-cool)" : "var(--board-warm)"
}

export function rankCaption(reading: MetricReading, locale: Locale): string | null {
  if (reading.percentile === null) return null
  const rank = Math.round(reading.percentile)
  const years = reading.rankDays / 365
  const zhWindow = years >= 1 ? `近 ${Math.round(years)} 年` : `近 ${reading.rankDays} 天`
  const enWindow = years >= 1 ? `last ${Math.round(years)} years` : `last ${reading.rankDays} days`
  return locale === "zh" ? `高于${zhWindow} ${rank}% 的时间` : `Higher than ${rank}% of the ${enWindow}`
}
