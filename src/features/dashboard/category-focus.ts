import type { Transaction } from "@/domain/models"
import { countsInTotals } from "@/domain/spending"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { summarizeTransactions, type TransactionSummary } from "@/features/transactions/summary"

/** Which total is the headline for the selected category. */
export type CategoryMeasure = "spent" | "invested" | "transferred" | "income"

export function categoryMeasure(summary: TransactionSummary): CategoryMeasure {
  if (summary.spentMinor > 0) return "spent"
  if (summary.investedMinor !== 0) return "invested"
  if (summary.transferOutMinor > 0 || summary.transferInMinor > 0) return "transferred"
  return summary.incomeMinor > 0 ? "income" : "spent"
}

export function measureMinor(
  transactions: readonly Transaction[],
  measure: CategoryMeasure,
): number {
  const summary = summarizeTransactions(transactions)
  if (measure === "spent") return summary.spentMinor
  if (measure === "invested") return summary.investedMinor
  if (measure === "transferred") return summary.transferOutMinor
  return summary.incomeMinor
}

export interface MerchantTotal {
  merchant: string
  amountMinor: number
  count: number
}

export function topMerchants(
  transactions: readonly Transaction[],
  measure: CategoryMeasure,
  limit = 5,
): MerchantTotal[] {
  const totals = new Map<string, MerchantTotal>()
  for (const transaction of transactions) {
    if (!countsInTotals(transaction)) continue
    const amount = normalizeTransactionAmountMinor(
      transaction.amountMinor,
      transaction.transactionType,
    )
    const counted = measure === "income" ? amount : -amount
    if (counted <= 0) continue
    const merchant = transaction.description
    const total = totals.get(merchant) ?? { merchant, amountMinor: 0, count: 0 }
    total.amountMinor += counted
    total.count += 1
    totals.set(merchant, total)
  }
  return [...totals.values()]
    .toSorted(
      (left, right) =>
        right.amountMinor - left.amountMinor || left.merchant.localeCompare(right.merchant),
    )
    .slice(0, limit)
}

const DAY_MS = 86_400_000

function isoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10)
}

export interface PeriodComparison {
  label: string
  currentMinor: number
  previousMinor: number
}

/**
 * With both dates set, compares that window with the equally long one before
 * it. Otherwise compares the latest month in the data with the month before.
 * `allDates` must carry every filter except the date range.
 */
export function comparePreviousPeriod(
  allDates: readonly Transaction[],
  range: { startDate: string; endDate: string },
  latestDate: string,
  measure: CategoryMeasure,
): PeriodComparison | null {
  const within = (from: string, to: string) =>
    measureMinor(
      allDates.filter((transaction) => transaction.date >= from && transaction.date <= to),
      measure,
    )
  if (range.startDate && range.endDate) {
    const start = Date.parse(`${range.startDate}T00:00:00Z`)
    const end = Date.parse(`${range.endDate}T00:00:00Z`)
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null
    const previousFrom = isoDay(start - (end - start) - DAY_MS)
    const previousTo = isoDay(start - DAY_MS)
    return {
      label: `vs ${previousFrom} – ${previousTo}`,
      currentMinor: within(range.startDate, range.endDate),
      previousMinor: within(previousFrom, previousTo),
    }
  }
  const month = latestDate.slice(0, 7)
  if (!month) return null
  const previousTo = isoDay(Date.parse(`${month}-01T00:00:00Z`) - DAY_MS)
  const previous = previousTo.slice(0, 7)
  return {
    label: `${month} vs ${previous}`,
    currentMinor: within(`${month}-01`, `${month}-31`),
    previousMinor: within(`${previous}-01`, previousTo),
  }
}
