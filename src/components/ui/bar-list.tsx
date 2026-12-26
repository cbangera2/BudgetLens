import type { ReactNode } from "react"

import { useChartTip } from "@/components/ui/chart-tip"
import { StackedBar, type BarSegment } from "@/components/ui/stacked-bar"

export interface BarItem {
  key: string
  label: ReactNode
  /** Small note beside the value, such as a count. */
  detail?: ReactNode
  value: number
  valueLabel: string
  /** Colour of a bar with a single part. */
  color?: string
  /** Splits the bar; the parts should add up to the value. */
  segments?: readonly BarSegment[]
}

/** Ranked rows, each with a bar showing its share of the largest. */
export function BarList({ items, label }: { items: readonly BarItem[]; label?: string }) {
  const max = Math.max(0, ...items.map((item) => item.value))
  const { show, containerProps, tip } = useChartTip()
  return (
    <div className="relative" {...containerProps}>
      <ul className="grid grid-cols-1 gap-3" aria-label={label}>
        {items.map((item) => (
          <li key={item.key} className="grid min-w-0 grid-cols-1 gap-1 text-sm">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">{item.label}</span>
              <span className="shrink-0 tabular-nums">
                {item.detail ? (
                  <span className="mr-2 text-xs text-muted-foreground">{item.detail}</span>
                ) : null}
                {item.valueLabel}
              </span>
            </span>
            <StackedBar
              segments={
                item.segments ?? [
                  {
                    key: item.key,
                    label: "",
                    value: item.value,
                    valueLabel: item.valueLabel,
                    color: item.color ?? "var(--primary)",
                  },
                ]
              }
              width={max > 0 ? item.value / max : 0}
              {...(item.segments
                ? {
                    onHover: (segment: BarSegment | null) =>
                      show(
                        segment && {
                          title: segment.label,
                          color: segment.color,
                          value: segment.valueLabel,
                        },
                      ),
                  }
                : {})}
            />
          </li>
        ))}
      </ul>
      {tip}
    </div>
  )
}
