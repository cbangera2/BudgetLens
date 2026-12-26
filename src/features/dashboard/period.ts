import { monthBounds } from "@/components/ui/period-control"

export type PeriodMode = "month" | "year" | "ytd" | "all"

export interface PeriodRange {
  startDate: string
  endDate: string
}

/** Which preset the bounds are, or "custom" for dates picked by hand. */
export function periodModeOf(range: PeriodRange, today: string): PeriodMode | "custom" {
  const { startDate, endDate } = range
  if (!startDate && !endDate) return "all"
  if (!startDate || !endDate) return "custom"
  const month = monthBounds(startDate.slice(0, 7))
  if (startDate === month.startDate && endDate === month.endDate) return "month"
  const year = startDate.slice(0, 4)
  if (startDate !== `${year}-01-01`) return "custom"
  if (endDate === `${year}-12-31`) return "year"
  return endDate === today && year === today.slice(0, 4) ? "ytd" : "custom"
}

/**
 * The bounds for a preset. Month and year stay near what is already chosen, so
 * going from March 2024 to Year shows 2024.
 */
export function rangeFor(
  mode: PeriodMode,
  from: PeriodRange,
  latestDate: string,
  today: string,
): PeriodRange {
  if (mode === "all") return { startDate: "", endDate: "" }
  if (mode === "ytd") return { startDate: `${today.slice(0, 4)}-01-01`, endDate: today }
  const anchor = from.endDate && from.endDate < latestDate ? from.endDate : latestDate
  if (mode === "month") return monthBounds(anchor.slice(0, 7))
  const year = anchor.slice(0, 4)
  return { startDate: `${year}-01-01`, endDate: `${year}-12-31` }
}
