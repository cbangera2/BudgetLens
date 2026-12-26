import { Button } from "@/components/ui/button"
import { monthBounds, PeriodControl, shiftMonth } from "@/components/ui/period-control"

import { periodModeOf, rangeFor, type PeriodMode, type PeriodRange } from "./period"

const MODES: readonly { mode: PeriodMode; label: string }[] = [
  { mode: "month", label: "Month" },
  { mode: "year", label: "Year" },
  { mode: "ytd", label: "YTD" },
  { mode: "all", label: "All" },
]

const monthTitle = new Intl.DateTimeFormat(undefined, {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})

/** One tap between a month, a year, the year so far and everything. */
export function PeriodSwitcher({
  range,
  latestDate,
  today,
  onChange,
}: {
  range: PeriodRange
  /** Newest transaction, so Month and Year open on data rather than an empty period. */
  latestDate: string
  today: string
  onChange: (range: PeriodRange) => void
}) {
  const mode = periodModeOf(range, today)
  const month = range.startDate.slice(0, 7)
  const year = Number(range.startDate.slice(0, 4))

  return (
    <div className="flex flex-wrap items-center gap-2">
      <fieldset className="flex rounded-lg border bg-muted/50 p-0.5">
        <legend className="sr-only">Period</legend>
        {MODES.map((item) => (
          <Button
            key={item.mode}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={mode === item.mode}
            className="aria-pressed:bg-background aria-pressed:shadow-sm pointer-coarse:h-11"
            onClick={() => onChange(rangeFor(item.mode, range, latestDate, today))}
          >
            {item.label}
          </Button>
        ))}
      </fieldset>
      {mode === "month" && (
        <PeriodControl
          unit="month"
          label={monthTitle.format(Date.parse(`${month}-01T00:00:00Z`))}
          onStep={(direction) => onChange(monthBounds(shiftMonth(month, direction)))}
        />
      )}
      {mode === "year" && (
        <PeriodControl
          unit="year"
          label={String(year)}
          onStep={(direction) =>
            onChange({
              startDate: `${year + direction}-01-01`,
              endDate: `${year + direction}-12-31`,
            })
          }
        />
      )}
    </div>
  )
}
