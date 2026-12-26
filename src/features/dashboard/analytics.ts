import type { Transaction } from "@/domain/models"
import { spendingAmountMinor } from "@/domain/spending"

const DAY_MS = 86_400_000
const time = (date: string) => Date.parse(`${date}T00:00:00Z`)

export interface PacePoint {
  day: number
  current: number | null
  previous: number | null
}

/** Running spend, day by day, for a window and the one before it. */
export function spendingPace(
  rows: readonly Transaction[],
  current: readonly [string, string],
  previous: readonly [string, string],
  latestDate: string,
): PacePoint[] {
  const daily = ([from, to]: readonly [string, string]) => {
    const length = Math.round((time(to) - time(from)) / DAY_MS) + 1
    const totals = Array.from({ length: Math.max(0, length) }, () => 0)
    for (const row of rows) {
      if (row.date < from || row.date > to) continue
      const index = Math.round((time(row.date) - time(from)) / DAY_MS)
      totals[index] = (totals[index] ?? 0) + spendingAmountMinor(row)
    }
    let running = 0
    return totals.map((value) => (running += value))
  }
  const now = daily(current)
  const before = daily(previous)
  // Days after the newest transaction have not happened yet.
  const elapsed =
    latestDate < current[1]
      ? Math.max(0, Math.round((time(latestDate) - time(current[0])) / DAY_MS) + 1)
      : now.length
  return Array.from({ length: Math.max(now.length, before.length) }, (_, index) => ({
    day: index + 1,
    current: index < elapsed ? (now[index] ?? null) : null,
    previous: before[index] ?? null,
  }))
}

export interface CategoryChange {
  category: string
  currentMinor: number
  previousMinor: number
  changeMinor: number
}

export function categoryChanges(
  current: readonly Transaction[],
  previous: readonly Transaction[],
  limit = 6,
): CategoryChange[] {
  const totals = new Map<string, CategoryChange>()
  const add = (rows: readonly Transaction[], key: "currentMinor" | "previousMinor") => {
    for (const row of rows) {
      const amount = spendingAmountMinor(row)
      if (amount === 0) continue
      const category = row.category?.trim() || "Uncategorized"
      const entry = totals.get(category) ?? {
        category,
        currentMinor: 0,
        previousMinor: 0,
        changeMinor: 0,
      }
      entry[key] += amount
      entry.changeMinor = entry.currentMinor - entry.previousMinor
      totals.set(category, entry)
    }
  }
  add(current, "currentMinor")
  add(previous, "previousMinor")
  return [...totals.values()]
    .filter((entry) => entry.changeMinor !== 0)
    .toSorted((left, right) => Math.abs(right.changeMinor) - Math.abs(left.changeMinor))
    .slice(0, limit)
}

export interface SpendingPatterns {
  purchases: number
  perDayMinor: number
  perMonthMinor: number
  medianMinor: number
  quietDays: number
  days: number
  /** Total spent by weekday, Sunday first. */
  weekdays: number[]
  /** The biggest categories, then `Other` if more were folded into it. */
  categories: string[]
  /** Per weekday, the spend of each of `categories`. */
  weekdayParts: number[][]
}

const sum = (values: readonly number[]) => values.reduce((all, value) => all + value, 0)

export function spendingPatterns(
  rows: readonly Transaction[],
  range: { startDate: string; endDate: string },
  limit = 5,
): SpendingPatterns | null {
  if (rows.length === 0) return null
  const dates = rows.map((row) => row.date).toSorted()
  const from = range.startDate || dates[0]!
  // A range running past the data is only averaged up to the newest row.
  const last = dates.at(-1)!
  const to = range.endDate && range.endDate < last ? range.endDate : last
  const amounts: number[] = []
  const spendDays = new Set<string>()
  const weekdays = [0, 0, 0, 0, 0, 0, 0]
  let total = 0
  const byCategory = new Map<string, number[]>()
  for (const row of rows) {
    const amount = spendingAmountMinor(row)
    if (amount === 0) continue
    amounts.push(amount)
    total += amount
    spendDays.add(row.date)
    const weekday = new Date(time(row.date)).getUTCDay()
    weekdays[weekday] = (weekdays[weekday] ?? 0) + amount
    const category = row.category?.trim() || "Uncategorized"
    const parts = byCategory.get(category) ?? [0, 0, 0, 0, 0, 0, 0]
    parts[weekday] = (parts[weekday] ?? 0) + amount
    byCategory.set(category, parts)
  }
  if (amounts.length === 0) return null
  const days = Math.max(1, Math.round((time(to) - time(from)) / DAY_MS) + 1)
  const sorted = amounts.toSorted((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const medianMinor =
    sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2)
  const ranked = [...byCategory]
    .filter(([category]) => category !== "Other")
    .toSorted((left, right) => sum(right[1]) - sum(left[1]))
    .slice(0, limit)
    .map(([category]) => category)
  const rest = [...byCategory.keys()].filter((category) => !ranked.includes(category))
  const categories = rest.length > 0 ? [...ranked, "Other"] : ranked
  const weekdayParts = weekdays.map((_, day) =>
    categories.map((category) =>
      sum(
        (category === "Other" ? rest : [category]).map((name) => byCategory.get(name)?.[day] ?? 0),
      ),
    ),
  )
  return {
    categories,
    weekdayParts,
    purchases: amounts.length,
    perDayMinor: Math.round(total / days),
    perMonthMinor: Math.round((total / days) * 30.4375),
    medianMinor,
    quietDays: Math.max(0, days - spendDays.size),
    days,
    weekdays,
  }
}
