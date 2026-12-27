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
    // What you were paid back is neither your spending nor your income.
    if (transaction.paybackForId) continue
    const counted = measure === "income" ? amount : -amount - (transaction.paidBackMinor ?? 0)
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

export interface PeriodWindows {
  label: string
  current: [string, string]
  previous: [string, string]
}

/**
 * With both dates set, that window and the equally long one before it.
 * Otherwise the latest month in the data and the month before.
 */
export function periodWindows(
  range: { startDate: string; endDate: string },
  latestDate: string,
): PeriodWindows | null {
  if (range.startDate && range.endDate) {
    const start = Date.parse(`${range.startDate}T00:00:00Z`)
    const end = Date.parse(`${range.endDate}T00:00:00Z`)
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null
    const previousFrom = isoDay(start - (end - start) - DAY_MS)
    const previousTo = isoDay(start - DAY_MS)
    return {
      label: `vs ${previousFrom} – ${previousTo}`,
      current: [range.startDate, range.endDate],
      previous: [previousFrom, previousTo],
    }
  }
  const month = latestDate.slice(0, 7)
  if (!month) return null
  const previousTo = isoDay(Date.parse(`${month}-01T00:00:00Z`) - DAY_MS)
  const previous = previousTo.slice(0, 7)
  return {
    label: `${month} vs ${previous}`,
    current: [`${month}-01`, `${month}-31`],
    previous: [`${previous}-01`, previousTo],
  }
}

export function inWindow(
  transactions: readonly Transaction[],
  [from, to]: [string, string],
): Transaction[] {
  return transactions.filter((transaction) => transaction.date >= from && transaction.date <= to)
}

/** `allDates` must carry every filter except the date range. */
export function comparePreviousPeriod(
  allDates: readonly Transaction[],
  range: { startDate: string; endDate: string },
  latestDate: string,
  measure: CategoryMeasure,
): PeriodComparison | null {
  const windows = periodWindows(range, latestDate)
  if (!windows) return null
  return {
    label: windows.label,
    currentMinor: measureMinor(inWindow(allDates, windows.current), measure),
    previousMinor: measureMinor(inWindow(allDates, windows.previous), measure),
  }
}
