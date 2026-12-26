import { useState, type PointerEvent } from "react"

import { formatMoney } from "./format"

export interface Tip {
  title: string
  color: string
  valueMinor: number
  /** Part of the whole, 0 to 1. */
  share: number
}

function formatPercent(share: number): string {
  const percent = share * 100
  return percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`
}

/**
 * A hover card that follows the pointer. Put `containerProps` on a `relative`
 * element around the chart and render `tip` inside it.
 */
export function useChartTip() {
  const [hovered, setHovered] = useState<Tip | null>(null)
  const [point, setPoint] = useState({ x: 0, y: 0, width: 0 })

  const move = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setPoint({ x: event.clientX - box.left, y: event.clientY - box.top, width: box.width })
  }
  // Past the middle the card sits left of the pointer, so it stays in the chart.
  const flip = point.x > point.width / 2

  return {
    hovered,
    show: setHovered,
    containerProps: {
      onPointerMove: move,
      onPointerDown: move,
      onPointerLeave: () => setHovered(null),
    },
    tip: hovered && (
      <div
        role="tooltip"
        className="pointer-events-none absolute z-20 w-max max-w-56 rounded-lg border bg-card px-3 py-2 text-xs text-card-foreground shadow-lg"
        style={{
          left: point.x,
          top: point.y,
          transform: `translate(${flip ? "calc(-100% - 12px)" : "12px"}, -50%)`,
        }}
      >
        <p className="flex items-center gap-1.5 font-medium">
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ background: hovered.color }}
            aria-hidden="true"
          />
          <span data-private-name className="min-w-0 break-words">
            {hovered.title}
          </span>
        </p>
        <p className="mt-1 text-sm font-semibold tabular-nums">
          {formatMoney(hovered.valueMinor)}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {formatPercent(hovered.share)}
          </span>
        </p>
      </div>
    ),
  }
}
