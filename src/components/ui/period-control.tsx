import { ChevronLeft, ChevronRight } from "lucide-react"

import { Button } from "@/components/ui/button"

/** `‹ December 2026 ›` with one way back to the default. */
export function PeriodControl({
  label,
  unit,
  onStep,
  onReset,
  resetLabel,
  month,
  onMonth,
}: {
  label: string
  unit: "month" | "year"
  onStep: (direction: -1 | 1) => void
  onReset?: (() => void) | undefined
  resetLabel?: string
  /** Lets a month be typed or picked directly instead of only stepped to. */
  month?: string
  onMonth?: (month: string) => void
}) {
  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 pointer-coarse:size-11"
        aria-label={`Previous ${unit}`}
        onClick={() => onStep(-1)}
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </Button>
      {month && onMonth ? (
        <input
          type="month"
          aria-label="Month"
          value={month}
          onChange={(event) => {
            if (event.target.value) onMonth(event.target.value)
          }}
          className="h-8 w-40 rounded-md border border-input bg-background px-2 text-sm pointer-coarse:h-11"
        />
      ) : (
        <output className="min-w-28 text-center text-sm font-medium tabular-nums">{label}</output>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 pointer-coarse:size-11"
        aria-label={`Next ${unit}`}
        onClick={() => onStep(1)}
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </Button>
      {onReset && resetLabel ? (
        <Button type="button" variant="ghost" size="sm" onClick={onReset}>
          {resetLabel}
        </Button>
      ) : null}
    </div>
  )
}

/** `YYYY-MM` moved by whole months. */
export function shiftMonth(month: string, by: number): string {
  const [year = 0, value = 1] = month.split("-").map(Number)
  return new Date(Date.UTC(year, value - 1 + by, 1)).toISOString().slice(0, 7)
}

export function monthBounds(month: string): { startDate: string; endDate: string } {
  const [year = 0, value = 1] = month.split("-").map(Number)
  const last = new Date(Date.UTC(year, value, 0)).toISOString().slice(0, 10)
  return { startDate: `${month}-01`, endDate: last }
}
