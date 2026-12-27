import { Link } from "@tanstack/react-router"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { repositories } from "@/db/repositories"
import type { Transaction } from "@/domain/models"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { formatMoney } from "@/features/dashboard/format"

import {
  findCounterparts,
  linkReimbursement,
  MATCH_WINDOW_DAYS,
  REIMBURSEMENT_LABEL,
  unlinkReimbursement,
} from "./reimbursement"

function Summary({ transaction }: { transaction: Transaction }) {
  return (
    <span className="min-w-0">
      <Link
        data-private-name
        to="/transactions/$transactionId"
        params={{ transactionId: transaction.id }}
        className="block truncate font-medium underline-offset-4 hover:underline"
      >
        {transaction.description}
      </Link>
      <span className="block text-xs text-muted-foreground">
        {transaction.date} ·{" "}
        {formatMoney(
          normalizeTransactionAmountMinor(transaction.amountMinor, transaction.transactionType),
        )}
      </span>
    </span>
  )
}

/** Whether this transaction counts in totals, and its work reimbursement link. */
export function TotalsCard({
  transaction,
  transactions,
}: {
  transaction: Transaction
  transactions: readonly Transaction[]
}) {
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState("")
  const link = transaction.reimbursementId
  const counterpart = link
    ? transactions.find((row) => row.id !== transaction.id && row.reimbursementId === link)
    : undefined
  const candidates = searching && !link ? findCounterparts(transaction, transactions) : []
  const run = (action: Promise<unknown>) => {
    setError("")
    void action.catch(() => setError("That change could not be saved."))
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Totals</CardTitle>
        <CardDescription>
          Excluded transactions stay in the list but are left out of every total and chart.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <label className="flex min-h-9 items-center gap-2 font-medium">
          <input
            type="checkbox"
            checked={Boolean(transaction.excluded)}
            onChange={(event) =>
              run(
                repositories.transactions.update(transaction.id, {
                  excluded: event.target.checked,
                }),
              )
            }
          />
          Exclude from totals (one-time)
        </label>
        <div className="grid gap-2 border-t pt-4">
          <p className="font-medium">{REIMBURSEMENT_LABEL}</p>
          <p className="text-muted-foreground">
            For an expense your employer paid back in full. Both sides leave your totals.
          </p>
          {link ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {counterpart ? (
                <Summary transaction={counterpart} />
              ) : (
                <span className="text-muted-foreground">The other side was deleted.</span>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => run(unlinkReimbursement(repositories, transaction.id))}
              >
                Unlink
              </Button>
            </div>
          ) : searching ? (
            candidates.length === 0 ? (
              <p className="text-muted-foreground">
                No matching amount within {MATCH_WINDOW_DAYS} days.
              </p>
            ) : (
              <ul className="divide-y">
                {candidates.slice(0, 8).map((candidate) => (
                  <li key={candidate.id} className="flex items-center justify-between gap-3 py-2">
                    <Summary transaction={candidate} />
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Link ${candidate.description} on ${candidate.date}`}
                      onClick={() =>
                        run(linkReimbursement(repositories, transaction.id, candidate.id))
                      }
                    >
                      Link
                    </Button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div>
              <Button variant="outline" size="sm" onClick={() => setSearching(true)}>
                Find matching{" "}
                {normalizeTransactionAmountMinor(
                  transaction.amountMinor,
                  transaction.transactionType,
                ) < 0
                  ? "deposit"
                  : "expense"}
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
