import type { BudgetGoal, Transaction } from "@/domain/models"
import { spendingAmountMinor } from "@/domain/spending"

export interface BudgetSuggestion {
  category: string
  /** Mean spend per month over the window, months without any included. */
  averageMinor: number
  /** The average rounded up to the next $10. */
  amountMinor: number
  monthsSpent: number
  months: number
}

/**
 * Monthly budgets from what was actually spent. The current month is left out
 * because it is not over yet.
 */
export function suggestBudgets(
  transactions: readonly Transaction[],
  today: string,
  monthCount: number,
  goals: readonly BudgetGoal[] = [],
): BudgetSuggestion[] {
  const thisMonth = today.slice(0, 7)
  const months = [...new Set(transactions.map((row) => row.date.slice(0, 7)))]
    .filter((month) => month < thisMonth)
    .toSorted()
    .slice(-monthCount)
  if (months.length === 0) return []
  const included = new Set(months)
  const taken = new Set(
    goals.filter((goal) => goal.period === "monthly").map((goal) => goal.category.toLowerCase()),
  )
  const totals = new Map<string, { total: number; months: Set<string> }>()
  for (const row of transactions) {
    const month = row.date.slice(0, 7)
    const amount = spendingAmountMinor(row)
    const category = row.category?.trim()
    if (!category || amount === 0 || !included.has(month) || taken.has(category.toLowerCase()))
      continue
    const entry = totals.get(category) ?? { total: 0, months: new Set<string>() }
    entry.total += amount
    entry.months.add(month)
    totals.set(category, entry)
  }
  return [...totals]
    .map(([category, entry]) => {
      const averageMinor = Math.round(entry.total / months.length)
      return {
        category,
        averageMinor,
        amountMinor: Math.ceil(averageMinor / 1000) * 1000,
        monthsSpent: entry.months.size,
        months: months.length,
      }
    })
    .filter((item) => item.averageMinor >= 1000)
    .toSorted((left, right) => right.averageMinor - left.averageMinor)
}
