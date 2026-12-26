import { monthBounds, PeriodControl, shiftMonth } from "@/components/ui/period-control"
import { SegmentedControl, type Segment } from "@/components/ui/segmented-control"

import { formatMonth } from "./format"
import { periodModeOf, rangeFor, type PeriodMode, type PeriodRange } from "./period"

const MODES: readonly Segment<PeriodMode>[] = [
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
  { value: "ytd", label: "YTD" },
  { value: "all", label: "All" },
]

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
      <SegmentedControl
        label="Period"
        options={MODES}
        value={mode === "custom" ? null : mode}
        onChange={(next) => onChange(rangeFor(next, range, latestDate, today))}
      />
      {mode === "month" && (
        <PeriodControl
          unit="month"
          label={formatMonth(month)}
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
