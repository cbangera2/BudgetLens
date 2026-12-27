import type { Transaction } from "@/domain/models"
import { canBePaidBack } from "@/domain/paybacks"
import type { BudgetLensRepositories } from "@/domain/repositories"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"

type Store = Pick<BudgetLensRepositories, "transactions">

/** How long after a purchase its paybacks are looked for. */
export const PAYBACK_WINDOW_DAYS = 60
// Friends often pay a little before the charge posts.
const EARLY_DAYS = 3
const MAX_PEOPLE = 6
const PEER_PAYMENT = /venmo|zelle|cash ?app|paypal|p2p/i

export const signedMinor = (row: Transaction) =>
  normalizeTransactionAmountMinor(row.amountMinor, row.transactionType)

export const canBePayback = (row: Transaction) =>
  !row.excluded && !row.reimbursementId && signedMinor(row) > 0

/** What of a purchase nobody has paid back yet. */
export const remainingMinor = (purchase: Transaction) =>
  Math.max(0, -signedMinor(purchase) - (purchase.paidBackMinor ?? 0))

const slack = (amount: number) => Math.max(100, Math.round(amount * 0.02))

const daysAfter = (purchase: Transaction, payback: Transaction) =>
  (Date.parse(payback.date) - Date.parse(purchase.date)) / 86_400_000

/** 0 for an even share of the price, 1 for a person-to-person payment, else 2. */
function rank(purchase: Transaction, payback: Transaction): number {
  const total = -signedMinor(purchase)
  const amount = signedMinor(payback)
  for (let people = 2; people <= MAX_PEOPLE; people += 1) {
    if (Math.abs(amount - total / people) <= slack(total / people)) return 0
  }
  return PEER_PAYMENT.test(`${payback.description} ${payback.category ?? ""}`) ? 1 : 2
}

function fits(purchase: Transaction, payback: Transaction): boolean {
  const gap = daysAfter(purchase, payback)
  const left = remainingMinor(purchase)
  return (
    gap >= -EARLY_DAYS &&
    gap <= PAYBACK_WINDOW_DAYS &&
    left > 0 &&
    signedMinor(payback) <= left + slack(left)
  )
}

/** Likely paybacks for a purchase, best first. */
export function suggestPaybacks(purchase: Transaction, rows: readonly Transaction[]) {
  return rows
    .filter((row) => canBePayback(row) && !row.paybackForId && fits(purchase, row))
    .toSorted(
      (a, b) =>
        rank(purchase, a) - rank(purchase, b) ||
        Math.abs(daysAfter(purchase, a)) - Math.abs(daysAfter(purchase, b)),
    )
}

/** Likely purchases a payment is for, best first. */
export function suggestPurchases(payback: Transaction, rows: readonly Transaction[]) {
  return rows
    .filter((row) => canBePaidBack(row) && fits(row, payback))
    .toSorted(
      (a, b) =>
        rank(a, payback) - rank(b, payback) ||
        Math.abs(daysAfter(a, payback)) - Math.abs(daysAfter(b, payback)),
    )
}

/** A hand-picked selection that reads as one purchase and the money back for it. */
export function paybackSelection(rows: readonly Transaction[]) {
  const purchases = rows.filter(canBePaidBack)
  const paybacks = rows.filter(canBePayback)
  if (purchases.length !== 1 || paybacks.length === 0) return null
  if (purchases.length + paybacks.length !== rows.length) return null
  return { purchaseId: purchases[0]!.id, paybackIds: paybacks.map((row) => row.id) }
}

export function linkPaybacks(store: Store, purchaseId: string, paybackIds: string[]) {
  return store.transactions.updateMany(paybackIds, { paybackForId: purchaseId })
}

export async function unlinkPayback(store: Store, paybackId: string) {
  await store.transactions.update(paybackId, { paybackForId: null })
}
