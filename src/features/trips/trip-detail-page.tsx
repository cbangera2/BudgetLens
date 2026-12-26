import { Link, useNavigate } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { ArrowLeft, Pencil, Plus, Trash2, X } from "lucide-react"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { MenuItem } from "@/components/ui/menu"
import { PageHeader, PageLayout } from "@/components/ui/page-header"
import { repositories } from "@/db/repositories"
import { categoryName } from "@/domain/category-style"
import type { Transaction } from "@/domain/models"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { CategoryName } from "@/features/categories/category-icon"
import { useCategoryStyles } from "@/features/categories/store"
import { formatMoney, formatMoneyRounded } from "@/features/dashboard/format"
import { isSupersededSplitParent } from "@/features/splits/splits"
import { notifyDeletedWithUndo, toastDeleteFailed } from "@/lib/undo-buffer"

import { daysBetween, type Assignment } from "./assign"
import { addToTrip, listTrips, removeFromTrip } from "./store"
import { summarizeTrips, type TripSummary } from "./summary"
import {
  CategoryBar,
  CoverageNote,
  dateRange,
  formatDay,
  plural,
  Stat,
  TripForm,
} from "./trip-parts"

const REASONS: Record<Assignment["reason"], string> = {
  added: "Added by you",
  during: "During trip",
  booking: "Booked ahead",
  refund: "Refund",
}

const PICKER_LIMIT = 20

/** Spending on each day of the trip, with everything booked earlier in one bar. */
function DailyChart({ summary }: { summary: TripSummary }) {
  const { trip } = summary
  const buckets = new Map<string, number>()
  const start = Date.parse(`${trip.startDate}T00:00:00Z`)
  for (let day = 0; day <= summary.nights; day += 1) {
    buckets.set(new Date(start + day * 86_400_000).toISOString().slice(0, 10), 0)
  }
  let before = 0
  let after = 0
  for (const { transaction, costMinor } of summary.assignments) {
    if (transaction.date < trip.startDate) before += costMinor
    else if (transaction.date > trip.endDate) after += costMinor
    else buckets.set(transaction.date, (buckets.get(transaction.date) ?? 0) + costMinor)
  }
  const bars = [
    ...(before ? [{ label: "Booked ahead", value: before }] : []),
    ...[...buckets].map(([date, value]) => ({
      label: formatDay(date, { year: undefined }),
      value,
    })),
    ...(after ? [{ label: "Posted after", value: after }] : []),
  ]
  const max = Math.max(1, ...bars.map((bar) => bar.value))
  return (
    <ol aria-label="Spending by day" className="relative flex h-44 items-end gap-1 overflow-x-auto">
      {bars.map((bar) => (
        <li
          key={bar.label}
          title={`${bar.label}: ${formatMoney(bar.value)}`}
          aria-label={`${bar.label}: ${formatMoney(bar.value)}`}
          className="flex h-full min-w-10 flex-1 flex-col items-center justify-end gap-1 text-[10px]"
        >
          <span className="tabular-nums">{bar.value ? formatMoneyRounded(bar.value) : ""}</span>
          <span
            className="w-full max-w-10 rounded-t bg-primary"
            style={{ height: `${(Math.max(0, bar.value) / max) * 70}%` }}
          />
          <span className="whitespace-nowrap text-muted-foreground">{bar.label}</span>
        </li>
      ))}
    </ol>
  )
}

function Row({
  transaction,
  detail,
  amount,
  action,
}: {
  transaction: Transaction
  detail: string
  amount: string
  action: React.ReactNode
}) {
  return (
    <li className="flex items-center gap-2 border-b py-2 last:border-0">
      <div className="min-w-0 flex-1">
        <Link
          data-private-name
          to="/transactions/$transactionId"
          params={{ transactionId: transaction.id }}
          className="block truncate text-sm font-medium hover:underline"
        >
          {transaction.description}
        </Link>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>{formatDay(transaction.date)}</span>
          <CategoryName category={transaction.category} />
          <span>{detail}</span>
        </p>
      </div>
      <span className="text-sm tabular-nums">{amount}</span>
      {action}
    </li>
  )
}

/** Search every other transaction; without a search, show the ones nearest the trip. */
function AddTransactions({
  summary,
  transactions,
  tripNames,
}: {
  summary: TripSummary
  transactions: Transaction[]
  tripNames: Map<string, string>
}) {
  const [query, setQuery] = useState("")
  const { trip } = summary
  const taken = new Set(summary.assignments.map((row) => row.transaction.id))
  const text = query.trim().toLocaleLowerCase()
  const distance = (row: Transaction) =>
    Math.max(0, daysBetween(row.date, trip.startDate), daysBetween(trip.endDate, row.date))
  const matches = transactions
    .filter(
      (row) =>
        !taken.has(row.id) &&
        !isSupersededSplitParent(row) &&
        (text
          ? `${row.description} ${categoryName(row.category)} ${row.date}`
              .toLocaleLowerCase()
              .includes(text)
          : distance(row) === 0),
    )
    .toSorted((a, b) => distance(a) - distance(b) || a.date.localeCompare(b.date))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add transactions</CardTitle>
        <CardDescription>
          {text ? "Matching transactions" : "Others dated during the trip"} ({matches.length})
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-2">
        <Input
          aria-label="Search transactions to add"
          placeholder="Search merchant, category or date"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ul>
          {matches.slice(0, PICKER_LIMIT).map((row) => (
            <Row
              key={row.id}
              transaction={row}
              detail={
                trip.trip.removedIds.includes(row.id)
                  ? "Removed by you"
                  : row.groupId
                    ? `In ${tripNames.get(row.groupId) ?? "a group"}`
                    : ""
              }
              amount={formatMoney(
                -normalizeTransactionAmountMinor(row.amountMinor, row.transactionType),
              )}
              action={
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Add ${row.description} to trip`}
                  onClick={() => void addToTrip(trip.id, row.id)}
                >
                  <Plus className="size-4" />
                </Button>
              }
            />
          ))}
        </ul>
        {matches.length > PICKER_LIMIT && (
          <p className="text-xs text-muted-foreground">Search to narrow the list.</p>
        )}
      </CardContent>
    </Card>
  )
}

export function TripDetailPageContent({ tripId }: { tripId: string }) {
  const navigate = useNavigate()
  const { colorFor } = useCategoryStyles()
  const [editing, setEditing] = useState(false)
  const data = useLiveQuery(async () => {
    const [transactions, trips, groups] = await Promise.all([
      repositories.transactions.list(),
      listTrips(),
      repositories.transactionGroups.list({ includeArchived: true }),
    ])
    return { transactions, trips, groups }
  }, [])
  // Every trip takes part, since a charge can only belong to one of them.
  const summary = useMemo(
    () =>
      data
        ? summarizeTrips(data.transactions, data.trips).find((row) => row.trip.id === tripId)
        : undefined,
    [data, tripId],
  )

  if (!data) return <output>Loading trip…</output>
  const back = (
    <Button asChild variant="ghost" size="sm" className="-ml-3 justify-self-start">
      <Link to="/trips">
        <ArrowLeft className="size-4" aria-hidden="true" /> All trips
      </Link>
    </Button>
  )
  if (!summary)
    return (
      <div className="grid gap-4">
        {back}
        <p>This trip no longer exists.</p>
      </div>
    )
  const { trip } = summary

  async function remove() {
    try {
      const members = await repositories.transactionGroups.members(trip.id)
      await repositories.transactionGroups.remove(trip.id)
      notifyDeletedWithUndo("Trip", {
        kind: "group",
        group: trip,
        memberIds: members.map((member) => member.id),
      })
      await navigate({ to: "/trips" })
    } catch {
      toastDeleteFailed("Trip")
    }
  }

  return (
    <PageLayout>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
        {back}
        <PageHeader
          title={trip.name}
          meta={`${dateRange(trip)}${trip.trip.status === "planned" ? " · Planned" : ""}`}
          secondaryActions={
            <MenuItem onSelect={() => void remove()}>
              <Trash2 aria-hidden="true" /> Delete trip
            </MenuItem>
          }
          primaryAction={
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden="true" /> Edit
            </Button>
          }
        />
        {trip.trip.destinations.length > 0 && (
          <p className="text-sm text-muted-foreground">{trip.trip.destinations.join(" · ")}</p>
        )}
        {trip.trip.notes && <p className="text-sm whitespace-pre-line">{trip.trip.notes}</p>}
      </div>
      {editing && <TripForm trip={trip} onClose={() => setEditing(false)} />}

      {summary.coverage !== "ok" && (
        <div>
          <CoverageNote coverage={summary.coverage} />
        </div>
      )}

      <section aria-label="Trip totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Total"
          value={formatMoney(summary.totalMinor)}
          hint={plural(summary.chargeCount, "charge")}
        />
        <Stat label="Per day" value={formatMoney(summary.perDayMinor)} />
        <Stat label="Nights" value={String(summary.nights)} />
        <Stat
          label="Reimbursed"
          value={formatMoney(summary.reimbursedMinor)}
          hint="Not in the total"
        />
      </section>

      {summary.categories.length > 0 && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>By category</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-3">
              <CategoryBar categories={summary.categories} />
              <ul className="grid gap-1 text-sm">
                {summary.categories.map((entry) => (
                  <li key={entry.name} className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: colorFor(entry.name) }}
                    />
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    <span className="tabular-nums">{formatMoney(entry.amountMinor)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>By day</CardTitle>
            </CardHeader>
            <CardContent>
              <DailyChart summary={summary} />
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Transactions</CardTitle>
          <CardDescription>
            Suggested automatically. Remove anything that was not part of the trip.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {summary.assignments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No transactions match this trip yet. You can add them below.
            </p>
          ) : (
            <ul aria-label="Trip transactions">
              {summary.assignments.map(({ transaction, reason, costMinor, reimbursedMinor }) => (
                <Row
                  key={transaction.id}
                  transaction={transaction}
                  detail={
                    reimbursedMinor
                      ? "Reimbursed, not counted"
                      : costMinor
                        ? REASONS[reason]
                        : "Not counted"
                  }
                  amount={formatMoney(reimbursedMinor || costMinor)}
                  action={
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove ${transaction.description} from trip`}
                      onClick={() => void removeFromTrip(trip.id, transaction.id)}
                    >
                      <X className="size-4" />
                    </Button>
                  }
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AddTransactions
        summary={summary}
        transactions={data.transactions}
        tripNames={new Map(data.groups.map((group) => [group.id, group.name]))}
      />
    </PageLayout>
  )
}
