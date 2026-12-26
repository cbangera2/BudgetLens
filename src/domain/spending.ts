import type { Transaction } from "@/domain/models"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"

/**
 * What a transaction means for spending totals. Money moved between your own
 * accounts (`transfer`, including credit-card payments) is neither spending nor
 * income, and money put into investments is saved rather than spent.
 */
export type CashFlowKind = "income" | "expense" | "invested" | "transfer" | "excluded"

type CashFlowInput = Pick<Transaction, "amountMinor" | "transactionType" | "category"> & {
  id?: string
  excluded?: boolean | undefined
}

let confirmedTransferIds: ReadonlySet<string> = new Set()

/**
 * Rows the user confirmed as transfers on Review. The transfers store keeps this
 * current, so every total agrees without each caller having to filter.
 */
export function setConfirmedTransfers(ids: ReadonlySet<string>): void {
  confirmedTransferIds = ids
}

const TRANSFER_CATEGORIES = new Set([
  "transfer",
  "transfers",
  "credit card payment",
  "credit card payments",
])
const INVESTMENT_CATEGORIES = new Set(["investment", "investments"])

export function cashFlowKind(transaction: CashFlowInput): CashFlowKind {
  if (transaction.excluded) return "excluded"
  if (transaction.id && confirmedTransferIds.has(transaction.id)) return "transfer"
  const category = transaction.category?.trim().toLocaleLowerCase() ?? ""
  if (TRANSFER_CATEGORIES.has(category)) return "transfer"
  if (INVESTMENT_CATEGORIES.has(category)) return "invested"
  const amount = normalizeTransactionAmountMinor(
    transaction.amountMinor,
    transaction.transactionType,
  )
  return amount > 0 ? "income" : "expense"
}

/** False for rows the user excluded; use it wherever raw amounts are added up. */
export function countsInTotals(transaction: { excluded?: boolean | undefined }): boolean {
  return !transaction.excluded
}

/** Positive amount spent, or 0 for income, transfers, and investments. */
export function spendingAmountMinor(transaction: CashFlowInput): number {
  if (cashFlowKind(transaction) !== "expense") return 0
  return Math.abs(
    normalizeTransactionAmountMinor(transaction.amountMinor, transaction.transactionType),
  )
}

/** Positive amount earned, or 0 for spending, transfers, and investments. */
export function incomeAmountMinor(transaction: CashFlowInput): number {
  if (cashFlowKind(transaction) !== "income") return 0
  return normalizeTransactionAmountMinor(transaction.amountMinor, transaction.transactionType)
}
