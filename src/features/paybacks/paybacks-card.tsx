import { Link } from "@tanstack/react-router"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { repositories } from "@/db/repositories"
import type { Transaction } from "@/domain/models"
import { canBePaidBack } from "@/domain/paybacks"
import { formatMoney } from "@/features/dashboard/format"

import {
  canBePayback,
  linkPaybacks,
  PAYBACK_WINDOW_DAYS,
  signedMinor,
  suggestPaybacks,
  suggestPurchases,
  unlinkPayback,
} from "./paybacks"

function Row({ row, action }: { row: Transaction; action: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <Link
          data-private-name
          to="/transactions/$transactionId"
          params={{ transactionId: row.id }}
          className="block truncate font-medium underline-offset-4 hover:underline"
        >
          {row.description}
        </Link>
        <span className="block text-xs text-muted-foreground">
          {row.date} · {formatMoney(signedMinor(row))}
        </span>
      </span>
      {action}
    </li>
  )
}

/** On a purchase, who paid you back; on money in, what it paid back. */
export function PaybacksCard({
  transaction,
  transactions,
}: {
  transaction: Transaction
  transactions: readonly Transaction[]
}) {
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState("")
  const isPurchase = canBePaidBack(transaction)
  if (!isPurchase && !canBePayback(transaction)) return null

  const linked = isPurchase
    ? transactions.filter((row) => row.paybackForId === transaction.id)
    : transactions.filter((row) => row.id === transaction.paybackForId)
  const linkable = isPurchase || linked.length === 0
  const suggestions =
    searching && linkable
      ? (isPurchase ? suggestPaybacks : suggestPurchases)(transaction, transactions).slice(0, 8)
      : []
  const run = (action: Promise<unknown>) => {
    setError("")
    void action.catch(() => setError("That change could not be saved."))
  }
  const paid = -signedMinor(transaction)
  const back = transaction.paidBackMinor ?? 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>{isPurchase ? "Paybacks" : "Pays you back for"}</CardTitle>
        <CardDescription>
          {isPurchase
            ? "Money others sent for this. Only your share counts as spending."
            : "Link this to a purchase and it stops counting as income."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {isPurchase && back > 0 ? (
          <p className="font-medium tabular-nums">
            Your share {formatMoney(Math.max(0, paid - back))} of {formatMoney(paid)}
          </p>
        ) : null}
        {isPurchase && linked.length > 0 ? <h3 className="font-medium">Paid back by</h3> : null}
        {linked.length > 0 ? (
          <ul className="divide-y" aria-label="Linked">
            {linked.map((row) => (
              <Row
                key={row.id}
                row={row}
                action={
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Unlink ${row.description} on ${row.date}`}
                    onClick={() =>
                      run(unlinkPayback(repositories, isPurchase ? row.id : transaction.id))
                    }
                  >
                    Unlink
                  </Button>
                }
              />
            ))}
          </ul>
        ) : null}
        {linkable && !searching ? (
          <div>
            <Button variant="outline" size="sm" onClick={() => setSearching(true)}>
              {isPurchase ? "Find paybacks" : "Find the purchase"}
            </Button>
          </div>
        ) : null}
        {searching && linkable ? (
          suggestions.length === 0 ? (
            <p className="text-muted-foreground">
              Nothing likely within {PAYBACK_WINDOW_DAYS} days. You can also select both on
              Transactions and choose Link as paybacks.
            </p>
          ) : (
            <div>
              <h3 className="font-medium text-muted-foreground">Suggestions</h3>
              <ul className="divide-y" aria-label="Suggestions">
                {suggestions.map((row) => (
                  <Row
                    key={row.id}
                    row={row}
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Link ${row.description} on ${row.date}`}
                        onClick={() =>
                          run(
                            isPurchase
                              ? linkPaybacks(repositories, transaction.id, [row.id])
                              : linkPaybacks(repositories, row.id, [transaction.id]),
                          )
                        }
                      >
                        Link
                      </Button>
                    }
                  />
                ))}
              </ul>
            </div>
          )
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
