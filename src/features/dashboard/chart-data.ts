import type { Transaction } from "@/domain/models"
import { spendingAmountMinor } from "@/domain/spending"

const DAY_MS = 86_400_000
const time = (date: string) => Date.parse(`${date}T00:00:00Z`)
const iso = (value: number) => new Date(value).toISOString().slice(0, 10)

export interface CalendarDay {
  date: string
  amountMinor: number
  /** 0 for nothing spent, then 1 to 4 from light to heavy. */
  level: 0 | 1 | 2 | 3 | 4
}

/**
 * Whole weeks, Sunday first, covering the year up to `end`. Levels are by
 * quartile of the days with spending, so one rent day does not wash out the rest.
 */
export function spendingCalendar(rows: readonly Transaction[], end: string): CalendarDay[][] {
  const first = time(end) - 364 * DAY_MS
  const start = first - new Date(first).getUTCDay() * DAY_MS
  const totals = new Map<string, number>()
  for (const row of rows) {
    const amount = spendingAmountMinor(row)
    if (amount === 0 || row.date < iso(start) || row.date > end) continue
    totals.set(row.date, (totals.get(row.date) ?? 0) + amount)
  }
  const sorted = [...totals.values()].filter((value) => value > 0).toSorted((a, b) => a - b)
  const levelOf = (amount: number): CalendarDay["level"] => {
    if (amount <= 0) return 0
    const rank = sorted.filter((value) => value <= amount).length / sorted.length
    return rank <= 0.25 ? 1 : rank <= 0.5 ? 2 : rank <= 0.75 ? 3 : 4
  }
  const weeks: CalendarDay[][] = []
  for (let day = start; day <= time(end); day += DAY_MS) {
    const date = iso(day)
    const amountMinor = totals.get(date) ?? 0
    if (new Date(day).getUTCDay() === 0) weeks.push([])
    weeks.at(-1)!.push({ date, amountMinor, level: levelOf(amountMinor) })
  }
  return weeks
}

export const OTHER = "Other"

export interface CategoryMonths {
  /** Largest first, with `Other` last when categories were folded into it. */
  categories: string[]
  months: { month: string; values: number[] }[]
}

/** Spend per month for the biggest categories of the months shown. */
export function categoryMonths(
  rows: readonly Transaction[],
  months: readonly string[],
  limit = 6,
): CategoryMonths {
  const shown = new Set(months)
  const totals = new Map<string, number>()
  const cells = new Map<string, number>()
  for (const row of rows) {
    const month = row.date.slice(0, 7)
    const amount = spendingAmountMinor(row)
    if (amount === 0 || !shown.has(month)) continue
    const category = row.category?.trim() || "Uncategorized"
    totals.set(category, (totals.get(category) ?? 0) + amount)
    cells.set(`${month}\0${category}`, (cells.get(`${month}\0${category}`) ?? 0) + amount)
  }
  const ranked = [...totals]
    .filter(([category]) => category !== OTHER)
    .toSorted((a, b) => b[1] - a[1])
    .map(([category]) => category)
  const top = ranked.slice(0, limit)
  const rest = [...totals.keys()].filter((category) => !top.includes(category))
  const categories = rest.length > 0 ? [...top, OTHER] : top
  return {
    categories,
    months: months.map((month) => ({
      month,
      values: categories.map((category) =>
        (category === OTHER ? rest : [category]).reduce(
          (sum, name) => sum + (cells.get(`${month}\0${name}`) ?? 0),
          0,
        ),
      ),
    })),
  }
}
