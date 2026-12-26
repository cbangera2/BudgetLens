import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { repositories } from "@/db/repositories"
import { onlyActiveTransactions } from "@/features/splits/splits"
import { maskMoney } from "@/lib/money"

import { detectSubscriptions } from "./detect"

function formatMoney(amountMinor: number): string {
  return maskMoney(
    new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(
      amountMinor / 100,
    ),
  )
}

export function SubscriptionsSection() {
  const transactions = useLiveQuery(
    async () => onlyActiveTransactions(await repositories.transactions.list()),
    [],
  )
  const [showAll, setShowAll] = useState(false)

  if (!transactions) return <output>Loading subscriptions…</output>

  const { subscriptions, totalMonthlyBurnMinor } = detectSubscriptions(transactions)

  return (
    <section aria-label="Subscriptions">
      <Card>
        <CardHeader>
          <CardTitle>Subscriptions</CardTitle>
          <CardDescription>Recurring merchants detected from transaction history.</CardDescription>
        </CardHeader>
        <CardContent>
          {subscriptions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No recurring subscriptions detected yet.
            </p>
          ) : (
            <div className="grid gap-4">
              <p className="text-sm">
                Total monthly burn:{" "}
                <span className="font-semibold tabular-nums">
                  {formatMoney(totalMonthlyBurnMinor)}
                </span>
              </p>
              <ul className="divide-y">
                {(showAll ? subscriptions : subscriptions.slice(0, 5)).map((subscription) => (
                  <li
                    key={subscription.key}
                    className="flex items-center justify-between gap-4 py-3 text-sm"
                  >
                    <span>
                      <span data-private-name className="block font-medium">
                        {subscription.displayName}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {subscription.cadence} · {subscription.occurrences} charges · last{" "}
                        {subscription.lastDate}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatMoney(subscription.monthlyBurnMinor)}
                      <span className="text-xs text-muted-foreground">/mo</span>
                    </span>
                  </li>
                ))}
              </ul>
              {subscriptions.length > 5 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => setShowAll((value) => !value)}
                >
                  {showAll ? "Show fewer" : `Show all ${subscriptions.length}`}
                </Button>
              ) : null}
            </div>
          )}
          {/* bill-creep anchor: the creep list lives on Bills; link it from Subscriptions. */}
          <p className="mt-4 text-sm text-muted-foreground">
            <Link to="/bills" className="font-medium underline underline-offset-4">
              View bill creep increases
            </Link>
          </p>
        </CardContent>
      </Card>
    </section>
  )
}
