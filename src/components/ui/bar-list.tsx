import type { ReactNode } from "react"

export interface BarItem {
  key: string
  label: ReactNode
  /** Small note beside the value, such as a count. */
  detail?: ReactNode
  value: number
  valueLabel: string
}

/** Ranked rows, each with a bar showing its share of the largest. */
export function BarList({ items, label }: { items: readonly BarItem[]; label?: string }) {
  const max = Math.max(0, ...items.map((item) => item.value))
  return (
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
          <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span
              className="block h-full rounded-full bg-(--chart-expense)"
              style={{ width: `${max > 0 ? Math.max(1, (item.value / max) * 100) : 0}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  )
}
