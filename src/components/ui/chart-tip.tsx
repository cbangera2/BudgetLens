import { useState, type PointerEvent } from "react"

import { chartTooltipClass } from "@/components/ui/chart"
import { cn } from "@/lib/cn"

export interface Tip {
  title: string
  color: string
  value: string
  detail?: string
}

/**
 * A hover card that follows the pointer, for shapes Recharts gives no tooltip
 * for. Put `containerProps` on a `relative` element around the chart and render
 * `tip` inside it.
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
        className={cn(chartTooltipClass, "pointer-events-none absolute z-20 w-max max-w-56 gap-1")}
        style={{
          left: point.x,
          top: point.y,
          transform: `translate(${flip ? "calc(-100% - 12px)" : "12px"}, -50%)`,
        }}
      >
        <p className="flex items-center gap-2 font-medium">
          <span
            className="size-2.5 shrink-0 rounded-[3px]"
            style={{ background: hovered.color }}
            aria-hidden="true"
          />
          <span data-private-name className="min-w-0 break-words">
            {hovered.title}
          </span>
        </p>
        <p className="text-sm font-semibold tabular-nums">
          {hovered.value}
          {hovered.detail ? (
            <span className="ml-2 text-xs font-normal text-muted-foreground">{hovered.detail}</span>
          ) : null}
        </p>
      </div>
    ),
  }
}
