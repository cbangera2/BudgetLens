import type { Transaction } from "@/domain/models"
import type { BudgetLensRepositories } from "@/domain/repositories"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { isSupersededSplitParent } from "@/features/splits/splits"

export const REIMBURSEMENT_LABEL = "Work (reimbursed)"
export const MATCH_WINDOW_DAYS = 120

type Store = Pick<BudgetLensRepositories, "transactions">

function signed(transaction: Transaction): number {
  return normalizeTransactionAmountMinor(transaction.amountMinor, transaction.transactionType)
}

function dayGap(left: Transaction, right: Transaction): number {
  return Math.abs(Date.parse(left.date) - Date.parse(right.date)) / 86_400_000
}

/**
 * Possible other halves of a reimbursement: the exact amount in the opposite
 * direction within {@link MATCH_WINDOW_DAYS}, closest date first.
 */
export function findCounterparts(
  target: Transaction,
  transactions: readonly Transaction[],
): Transaction[] {
  const amount = signed(target)
  if (amount === 0) return []
  return transactions
    .filter(
      (other) =>
        other.id !== target.id &&
        !other.reimbursementId &&
        !isSupersededSplitParent(other) &&
        signed(other) === -amount &&
        dayGap(target, other) <= MATCH_WINDOW_DAYS,
    )
    .toSorted(
      (left, right) =>
        dayGap(target, left) - dayGap(target, right) || right.date.localeCompare(left.date),
    )
}

/** Exclude both sides from totals and tie them together. */
export async function linkReimbursement(store: Store, first: string, second: string) {
  const reimbursementId = globalThis.crypto.randomUUID()
  await store.transactions.updateMany([first, second], { excluded: true, reimbursementId })
}

/** Counting one side again releases the other; see `transactions.update`. */
export async function unlinkReimbursement(store: Store, id: string) {
  await store.transactions.update(id, { excluded: false })
}

/** The other side of `rows`' reimbursements, so bulk undo can restore it too. */
export function linkedCounterparts(
  rows: readonly Transaction[],
  transactions: readonly Transaction[],
): Transaction[] {
  const links = new Set(rows.flatMap((row) => row.reimbursementId ?? []))
  const ids = new Set(rows.map((row) => row.id))
  return transactions.filter(
    (row) => !ids.has(row.id) && row.reimbursementId && links.has(row.reimbursementId),
  )
}
