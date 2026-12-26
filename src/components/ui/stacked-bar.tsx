import { cn } from "@/lib/cn"

export interface BarSegment {
  key: string
  label: string
  value: number
  valueLabel: string
  color: string
}

/** One horizontal bar split into coloured parts. */
export function StackedBar({
  segments,
  width = 1,
  className,
  onHover,
}: {
  segments: readonly BarSegment[]
  /** Part of the track the whole bar covers, 0 to 1. */
  width?: number
  className?: string
  /** Given, hovering is reported; otherwise each part has a native title. */
  onHover?: (segment: BarSegment | null) => void
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0)
  return (
    <div className={cn("h-2 overflow-hidden rounded-full bg-muted", className)}>
      <span className="sr-only">
        {segments.map((segment) => `${segment.label} ${segment.valueLabel}`).join(", ")}
      </span>
      {total > 0 && (
        <div
          className="flex h-full gap-px overflow-hidden rounded-full"
          style={{ width: `${Math.max(1, width * 100)}%` }}
          aria-hidden="true"
        >
          {segments.map((segment) => (
            <span
              key={segment.key}
              title={onHover ? undefined : `${segment.label} ${segment.valueLabel}`}
              style={{
                width: `${(segment.value / total) * 100}%`,
                backgroundColor: segment.color,
              }}
              onPointerEnter={onHover && (() => onHover(segment))}
              onPointerLeave={onHover && (() => onHover(null))}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** The key to colours used across several bars. */
export function ColorLegend({ items }: { items: readonly { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            className="size-2 rounded-full"
            style={{ background: item.color }}
            aria-hidden="true"
          />
          {item.label}
        </li>
      ))}
    </ul>
  )
}
