import { monthBounds } from "@/components/ui/period-control"
import { isPresetRange, matchPreset, presetRange, type DatePreset } from "@/lib/date-ranges"

/** Calendar periods that can be stepped through, beside the shared presets. */
export const STEPPED_PERIODS = ["Month", "Year"] as const

export type PeriodMode = (typeof STEPPED_PERIODS)[number] | DatePreset

export interface PeriodRange {
  startDate: string
  endDate: string
}

function fits(mode: PeriodMode, { startDate, endDate }: PeriodRange, today: string): boolean {
  if (mode === "Month") {
    const month = monthBounds(startDate.slice(0, 7))
    return startDate === month.startDate && endDate === month.endDate
  }
  if (mode === "Year") {
    const year = startDate.slice(0, 4)
    return startDate === `${year}-01-01` && endDate === `${year}-12-31`
  }
  return isPresetRange({ from: startDate, to: endDate }, mode, today)
}

/**
 * The name of these bounds, or null for dates picked by hand. `chosen` wins when
 * it still fits, because a month can also be "LM" or "MTD".
 */
export function periodModeOf(
  range: PeriodRange,
  today: string,
  chosen: PeriodMode | null = null,
): PeriodMode | null {
  if (chosen && fits(chosen, range, today)) return chosen
  const preset = matchPreset({ from: range.startDate, to: range.endDate }, today)
  if (preset) return preset
  return STEPPED_PERIODS.find((mode) => range.startDate && fits(mode, range, today)) ?? null
}

/**
 * The bounds for a choice. Month and year stay near what is already chosen, so
 * going from March 2024 to Year shows 2024.
 */
export function rangeFor(
  mode: PeriodMode,
  from: PeriodRange,
  latestDate: string,
  today: string,
): PeriodRange {
  if (mode !== "Month" && mode !== "Year") {
    const range = presetRange(mode, today)
    return { startDate: range.from, endDate: range.to }
  }
  const anchor = from.endDate && from.endDate < latestDate ? from.endDate : latestDate
  if (mode === "Month") return monthBounds(anchor.slice(0, 7))
  const year = anchor.slice(0, 4)
  return { startDate: `${year}-01-01`, endDate: `${year}-12-31` }
}
