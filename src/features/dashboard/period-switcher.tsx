import { useState } from "react"

import { DateRangeSelect } from "@/components/ui/date-range-select"
import { monthBounds, PeriodControl, shiftMonth } from "@/components/ui/period-control"

import { formatMonth } from "./format"
import {
  periodModeOf,
  rangeFor,
  STEPPED_PERIODS,
  type PeriodMode,
  type PeriodRange,
} from "./period"

/** A range dropdown, with arrows when stepping by month or year. */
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
  const [chosen, setChosen] = useState<PeriodMode | null>(null)
  const mode = periodModeOf(range, today, chosen)
  const month = range.startDate.slice(0, 7)
  const year = Number(range.startDate.slice(0, 4))

  return (
    <div className="flex flex-wrap items-center gap-2">
      <DateRangeSelect
        extra={STEPPED_PERIODS}
        value={mode}
        onChange={(next) => {
          setChosen(next)
          onChange(rangeFor(next, range, latestDate, today))
        }}
      />
      {mode === "Month" && (
        <PeriodControl
          unit="month"
          label={formatMonth(month)}
          onStep={(direction) => onChange(monthBounds(shiftMonth(month, direction)))}
        />
      )}
      {mode === "Year" && (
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
