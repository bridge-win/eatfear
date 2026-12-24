import type { MetricAxis } from "@/lib/board/types"

import { scoreColor } from "./format"

interface ScoreBarProps {
  /** Marker position, 0-100. */
  position: number | null
  axis: MetricAxis
  score: number | null
  className?: string
}

/** Position on a neutral track; the marker colour repeats the text label beside it. */
export function ScoreBar({ position, axis, score, className }: ScoreBarProps) {
  return (
    <div className={className} aria-hidden="true">
      <div className="relative h-1.5 rounded-full bg-muted">
        {position !== null && (
          <span
            className="absolute top-1/2 h-3 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
            style={{ left: `${Math.min(99, Math.max(1, position))}%`, background: scoreColor(axis, score) }}
          />
        )}
      </div>
    </div>
  )
}
