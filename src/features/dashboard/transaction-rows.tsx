import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"

import type { Transaction } from "@/domain/models"

import { formatMoney } from "./format"

/** The short transaction list used by dashboard cards. */
export function TransactionRows({
  rows,
  meta,
}: {
  rows: readonly { transaction: Transaction; amountMinor: number }[]
  /** Second line under the description. */
  meta: (transaction: Transaction) => ReactNode
}) {
  return (
    <ul className="divide-y">
      {rows.map(({ transaction, amountMinor }) => (
        <li className="flex justify-between gap-4 py-3 text-sm" key={transaction.id}>
          <span className="min-w-0">
            <Link
              data-private-name
              to="/transactions/$transactionId"
              params={{ transactionId: transaction.id }}
              className="block truncate font-medium underline-offset-4 hover:underline"
            >
              {transaction.description}
            </Link>
            <span className="text-xs text-muted-foreground">{meta(transaction)}</span>
          </span>
          <span className="shrink-0 font-medium tabular-nums">{formatMoney(amountMinor)}</span>
        </li>
      ))}
    </ul>
  )
}
