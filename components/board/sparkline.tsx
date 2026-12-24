"use client"

import type { PointerEvent } from "react"

import type { Point } from "@/lib/board/types"

const WIDTH = 240
const HEIGHT = 48
const PAD = 3

interface SparklineProps {
  points: Point[]
  hovered: number | null
  onHover: (index: number | null) => void
}

export function Sparkline({ points, hovered, onHover }: SparklineProps) {
  if (points.length < 2) return null
  const values = points.map((point) => point.value)
  const low = Math.min(...values)
  const span = Math.max(...values) - low || 1
  const [start, end] = [points[0].time, points[points.length - 1].time]
  const x = (time: number) => PAD + ((time - start) / (end - start)) * (WIDTH - 2 * PAD)
  const y = (value: number) => HEIGHT - PAD - ((value - low) / span) * (HEIGHT - 2 * PAD)
  const marker = points[hovered ?? points.length - 1]

  const handleMove = (event: PointerEvent<SVGSVGElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const time = start + ((event.clientX - left) / width) * (end - start)
    let nearest = 0
    points.forEach((point, index) => {
      if (Math.abs(point.time - time) < Math.abs(points[nearest].time - time)) nearest = index
    })
    onHover(nearest)
  }

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      className="h-12 w-full touch-pan-y"
      aria-hidden="true"
      onPointerMove={handleMove}
      onPointerLeave={() => onHover(null)}
    >
      {low < 0 && low + span > 0 && (
        <line x1={PAD} x2={WIDTH - PAD} y1={y(0)} y2={y(0)} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
      )}
      <polyline
        points={points.map((point) => `${x(point.time).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ")}
        fill="none"
        stroke="var(--board-cool)"
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={x(marker.time)} x2={x(marker.time)} y1={y(marker.value)} y2={y(marker.value)}
        stroke="var(--board-cool)" strokeWidth={6} strokeLinecap="round" vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
