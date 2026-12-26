import type { ImportPreview } from "@/features/imports/types"

function monthIndex(date: string): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1
}

/** `date` moved by whole months, clamped to the month's length and to `today`. */
export function shiftDate(date: string, months: number, today: string): string {
  const index = monthIndex(date) + months
  const year = Math.floor(index / 12)
  const month = index - year * 12
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const day = Math.min(Number(date.slice(8, 10)), last)
  const shifted = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  return shifted > today ? today : shifted
}

/**
 * The sample budget is written with fixed dates. Moving it so its latest month
 * is the current one keeps "this month" views from looking empty.
 */
export function bringDemoUpToDate(
  preview: ImportPreview,
  today: string,
): { preview: ImportPreview; shift: (date: string) => string } {
  const latest = preview.transactions.reduce(
    (found, row) => (row.date > found ? row.date : found),
    "",
  )
  const months = latest ? monthIndex(today) - monthIndex(latest) : 0
  const shift = (date: string) => shiftDate(date, months, today)
  if (months <= 0) return { preview, shift: (date) => date }

  const moved = <T extends { date: string }>(rows: T[]): T[] =>
    rows.map((row) => ({ ...row, date: shift(row.date) }))
  // Days clamped onto today would otherwise collide in the dated series.
  const unique = <T extends { date: string }>(rows: T[], key: (row: T) => string): T[] => [
    ...new Map(moved(rows).map((row) => [`${key(row)}\0${row.date}`, row])).values(),
  ]

  return {
    shift,
    preview: {
      ...preview,
      transactions: moved(preview.transactions),
      wealth: unique(preview.wealth, (row) => row.series),
      wealthBreakdown: unique(preview.wealthBreakdown, (row) => row.segment),
      wealthAccounts: unique(
        preview.wealthAccounts,
        (row) => `${row.accountType}\0${row.sourceLabel}`,
      ),
    },
  }
}
