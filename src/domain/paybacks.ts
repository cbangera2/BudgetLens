// Money others pay you back for something you bought. A payback points at its
// purchase; what you paid yourself is worked out on every read, so deleting,
// undoing or restoring either side can never leave a total out of date.

import { SPLIT_PARENT_LABEL, type Transaction } from "@/domain/models"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"

const signed = (row: Transaction) =>
  normalizeTransactionAmountMinor(row.amountMinor, row.transactionType)

export function canBePaidBack(row: Transaction): boolean {
  return !row.excluded && !row.labels.includes(SPLIT_PARENT_LABEL) && signed(row) < 0
}

/**
 * Attach `paidBackMinor` to each purchase. A payback whose purchase no longer
 * counts loses its link here, so it shows as money in again.
 */
export function withPaybacks(rows: readonly Transaction[]): Transaction[] {
  const purchases = new Set(rows.filter(canBePaidBack).map((row) => row.id))
  const paid = new Map<string, number>()
  for (const row of rows) {
    const target = row.paybackForId
    if (target && purchases.has(target) && !row.excluded && signed(row) > 0) {
      paid.set(target, (paid.get(target) ?? 0) + signed(row))
    }
  }
  return rows.map(({ paidBackMinor: _stale, ...row }) => {
    const total = paid.get(row.id)
    return {
      ...row,
      ...(row.paybackForId && !purchases.has(row.paybackForId) ? { paybackForId: null } : {}),
      ...(total ? { paidBackMinor: total } : {}),
    }
  })
}
