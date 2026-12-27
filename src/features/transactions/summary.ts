import type { Transaction } from "@/domain/models"
import { cashFlowKind, spendingAmountMinor } from "@/domain/spending"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"

export interface CashFlowTotals {
  spentMinor: number
  incomeMinor: number
  /** Net money moved into investments (withdrawals reduce it). */
  investedMinor: number
  transferOutMinor: number
  transferInMinor: number
}

export interface MonthTotals extends CashFlowTotals {
  month: string
}

export interface TransactionSummary extends CashFlowTotals {
  count: number
  expenseCount: number
  netMinor: number
  /** Mean spend per spending transaction. */
  averageMinor: number
  /** Every month from the first to the last match, including empty ones. */
  months: MonthTotals[]
}

function emptyTotals(): CashFlowTotals {
  return {
    spentMinor: 0,
    incomeMinor: 0,
    investedMinor: 0,
    transferOutMinor: 0,
    transferInMinor: 0,
  }
}

function addTo(totals: CashFlowTotals, transaction: Transaction) {
  const amount = normalizeTransactionAmountMinor(
    transaction.amountMinor,
    transaction.transactionType,
  )
  switch (cashFlowKind(transaction)) {
    case "income":
      totals.incomeMinor += amount
      break
    case "expense":
      totals.spentMinor += spendingAmountMinor(transaction)
      break
    case "invested":
      totals.investedMinor -= amount
      break
    case "transfer":
      if (amount < 0) totals.transferOutMinor -= amount
      else totals.transferInMinor += amount
  }
}

function monthsBetween(first: string, last: string): string[] {
  const months: string[] = []
  let [year = 0, month = 0] = first.split("-").map(Number)
  // Bounded so a single mistyped year cannot produce an unbounded axis.
  for (let index = 0; index < 600; index += 1) {
    const key = `${year}-${String(month).padStart(2, "0")}`
    if (key > last) break
    months.push(key)
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return months
}

/** Totals over every transaction passed in, not just the visible page. */
export function summarizeTransactions(transactions: readonly Transaction[]): TransactionSummary {
  const totals = emptyTotals()
  const byMonth = new Map<string, CashFlowTotals>()
  let expenseCount = 0
  for (const transaction of transactions) {
    addTo(totals, transaction)
    if (cashFlowKind(transaction) === "expense") expenseCount += 1
    const month = transaction.date.slice(0, 7)
    let bucket = byMonth.get(month)
    if (!bucket) {
      bucket = emptyTotals()
      byMonth.set(month, bucket)
    }
    addTo(bucket, transaction)
  }
  const keys = [...byMonth.keys()].toSorted()
  const first = keys[0]
  const last = keys.at(-1)
  return {
    ...totals,
    count: transactions.length,
    expenseCount,
    netMinor: totals.incomeMinor - totals.spentMinor,
    averageMinor: expenseCount === 0 ? 0 : Math.round(totals.spentMinor / expenseCount),
    months:
      first && last
        ? monthsBetween(first, last).map((month) => ({
            month,
            ...(byMonth.get(month) ?? emptyTotals()),
          }))
        : [],
  }
}
