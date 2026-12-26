import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { Pencil, Trash2 } from "lucide-react"
import { useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { PageHeader } from "@/components/ui/page-header"
import { repositories } from "@/db/repositories"
import type { IsoDate, Transaction } from "@/domain/models"
import { BillCreepSection } from "@/features/bill-creep/bill-creep-section"
import { onlyActiveTransactions } from "@/features/splits/splits"
import { detectSubscriptions } from "@/features/subscriptions/detect"
import { detectTransferPairs, transferPairIds } from "@/features/transfers/detection"
import { confirmedTransferIds, readTransferFlags } from "@/features/transfers/store"

import { BillEditDialog, type BillEditResult } from "./bill-edit-dialog"
import {
  addMonthsToKey,
  canNavigateNext,
  canNavigatePrev,
  clampMonthKey,
  countOverdue,
  currentMonthKey,
  earliestSubscriptionMonth,
  formatBillMoney,
  isMonthKey,
  monthDayCount,
  monthEndIso,
  monthLabel,
  monthStartIso,
  monthStartWeekday,
  monthTotalMinor,
  OVERDUE_TOLERANCE_DAYS,
  projectMonthBills,
  resolveMonthBounds,
  toMonthKey,
  type BillOccurrence,
  type MonthKey,
} from "./calendar"
import { countDismissed, loadBillOverrides, saveBillOverrides } from "./overrides"
import type { BillOverride } from "./overrides"
import { transferExcludedMerchantKeys } from "./transfer-exclusion"

const WEEKDAY_HEADERS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const

function localTodayIso(): IsoDate {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function dayNumber(date: IsoDate): number {
  return Number(date.slice(8, 10))
}

function DayCell({
  date,
  bills,
  isToday,
  onEdit,
  onDelete,
}: {
  date: IsoDate
  bills: readonly BillOccurrence[]
  isToday: boolean
  onEdit: (subscriptionKey: string) => void
  onDelete: (subscriptionKey: string) => void
}) {
  return (
    <td data-date={date} data-today={isToday ? "true" : undefined} className="p-0.5 align-top">
      <div
        className={`min-w-0 overflow-hidden rounded-lg border p-1 sm:min-h-20 ${
          isToday ? "border-primary ring-1 ring-primary" : "border-border"
        }`}
      >
        <span
          className={`block px-0.5 text-xs tabular-nums ${
            isToday ? "font-bold text-primary" : "text-muted-foreground"
          }`}
        >
          {dayNumber(date)}
        </span>
        {bills.length > 0 ? (
          <ul
            aria-label={`${date}, ${bills.length} bill${bills.length === 1 ? "" : "s"}`}
            className="mt-1 grid min-w-0 gap-1"
          >
            {bills.map((occurrence) => (
              <BillChip
                key={`${occurrence.subscriptionKey}-${occurrence.date}`}
                occurrence={occurrence}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </ul>
        ) : null}
      </div>
    </td>
  )
}

/** Lay the month out as Sunday-first weeks; `null` pads days outside the month. */
interface MonthWeekCell {
  id: string
  date: IsoDate | null
}

interface MonthWeek {
  key: string
  cells: MonthWeekCell[]
}

function monthWeeks(month: MonthKey): MonthWeek[] {
  const cells: MonthWeekCell[] = []
  const leading = monthStartWeekday(month)
  for (let pad = 0; pad < leading; pad += 1) {
    cells.push({ id: `${month}-leading-${pad}`, date: null })
  }
  for (let day = 1; day <= monthDayCount(month); day += 1) {
    const date: IsoDate = `${month}-${String(day).padStart(2, "0")}`
    cells.push({ id: date, date })
  }
  let trailing = 0
  while (cells.length % 7 !== 0) {
    cells.push({ id: `${month}-trailing-${trailing}`, date: null })
    trailing += 1
  }
  const weeks: MonthWeek[] = []
  for (let start = 0; start < cells.length; start += 7) {
    const slice = cells.slice(start, start + 7)
    const firstDate = slice.find((cell) => cell.date !== null)?.date ?? month
    weeks.push({ key: firstDate, cells: slice })
  }
  return weeks
}

function BillChip({
  occurrence,
  onEdit,
  onDelete,
}: {
  occurrence: BillOccurrence
  onEdit: (subscriptionKey: string) => void
  onDelete: (subscriptionKey: string) => void
}) {
  const overdue = occurrence.status === "overdue"
  return (
    <li
      data-status={occurrence.status}
      aria-label={
        overdue
          ? `${occurrence.displayName} ${formatBillMoney(occurrence.amountMinor)} overdue, expected ${occurrence.date}`
          : `${occurrence.displayName} ${formatBillMoney(occurrence.amountMinor)} on ${occurrence.date}`
      }
      className={`min-w-0 overflow-hidden rounded-md border px-1.5 py-1 text-xs leading-tight ${
        overdue
          ? "border-destructive/60 bg-destructive/10 text-destructive"
          : "border-border bg-muted/60 text-foreground"
      }`}
    >
      <span data-private-name className="block truncate font-medium">
        {occurrence.displayName}
      </span>
      <span className="mt-0.5 flex flex-wrap items-center justify-between gap-x-1 tabular-nums">
        <span>{formatBillMoney(occurrence.amountMinor)}</span>
        {overdue ? <span className="font-semibold tracking-wide uppercase">Overdue</span> : null}
        <span className="ml-auto flex">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Edit ${occurrence.displayName} bill`}
            title="Edit bill"
            onClick={() => onEdit(occurrence.subscriptionKey)}
            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Pencil className="size-3" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Delete ${occurrence.displayName} bill`}
            title="Delete bill"
            onClick={() => onDelete(occurrence.subscriptionKey)}
            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Trash2 className="size-3" aria-hidden="true" />
          </Button>
        </span>
      </span>
    </li>
  )
}

export function BillCalendarPageContent({
  transactions: injectedTransactions,
  today: injectedToday,
  initialMonthKey,
}: {
  transactions?: readonly Transaction[] | undefined
  today?: IsoDate | undefined
  initialMonthKey?: MonthKey | undefined
} = {}) {
  const live = useLiveQuery(
    async () =>
      injectedTransactions ? null : onlyActiveTransactions(await repositories.transactions.list()),
    [injectedTransactions],
  )
  const today = injectedToday ?? localTodayIso()
  const transactions = injectedTransactions ?? live ?? null

  const subscriptions = useMemo(() => detectSubscriptions(transactions ?? []), [transactions])
  const bounds = useMemo(
    () => resolveMonthBounds(today, earliestSubscriptionMonth(subscriptions.subscriptions)),
    [today, subscriptions],
  )
  const currentMonth = currentMonthKey(today)
  const [viewedMonth, setViewedMonth] = useState<MonthKey>(() =>
    clampMonthKey(
      initialMonthKey && isMonthKey(initialMonthKey) ? initialMonthKey : currentMonth,
      bounds,
    ),
  )
  const [overrides, setOverrides] = useState(loadBillOverrides)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const clampedMonth = clampMonthKey(isMonthKey(viewedMonth) ? viewedMonth : currentMonth, bounds)

  // Transfer exclusion reuses detection output read-only: transaction ids that
  // take part in a detected transfer pair, plus ids the user already confirmed
  // as transfers. A merchant is hidden only when every supporting expense row
  // is flagged (see transfer-exclusion.ts).
  const excludedKeys = useMemo(() => {
    if (!transactions) return new Set<string>()
    const pairIds = transferPairIds(detectTransferPairs(transactions))
    const confirmedIds = confirmedTransferIds(readTransferFlags())
    return transferExcludedMerchantKeys(transactions, new Set([...pairIds, ...confirmedIds]))
  }, [transactions])

  const occurrences = useMemo(
    () =>
      projectMonthBills(subscriptions.subscriptions, clampedMonth, today, {
        overrides,
        excludedKeys,
      }),
    [subscriptions, clampedMonth, today, overrides, excludedKeys],
  )
  const byDate = useMemo(() => {
    const grouped = new Map<IsoDate, BillOccurrence[]>()
    for (const occurrence of occurrences) {
      grouped.set(occurrence.date, [...(grouped.get(occurrence.date) ?? []), occurrence])
    }
    return grouped
  }, [occurrences])
  const weeks = useMemo(() => monthWeeks(clampedMonth), [clampedMonth])

  if (!transactions) return <output>Loading bill calendar…</output>

  const totalMinor = monthTotalMinor(occurrences)
  const overdueCount = countOverdue(occurrences)
  const dismissedCount = countDismissed(overrides)
  const transferHiddenCount = subscriptions.subscriptions.filter((subscription) =>
    excludedKeys.has(subscription.key),
  ).length
  const prevMonth = addMonthsToKey(clampedMonth, -1)
  const nextMonth = addMonthsToKey(clampedMonth, 1)
  const prevEnabled = canNavigatePrev(clampedMonth, bounds)
  const nextEnabled = canNavigateNext(clampedMonth, bounds)
  const start = monthStartIso(clampedMonth)
  const end = monthEndIso(clampedMonth)
  const editingSubscription =
    editingKey === null
      ? undefined
      : subscriptions.subscriptions.find((subscription) => subscription.key === editingKey)
  const dismissedSubs = subscriptions.subscriptions.filter(
    (subscription) => overrides[subscription.key]?.dismissed === true,
  )

  function openEdit(key: string) {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditingKey(key)
  }

  function closeEdit() {
    setEditingKey(null)
    // Return focus to the invoking Edit button (the dialog traps Tab and
    // closes on Escape, so keyboard users never lose their place).
    openerRef.current?.focus()
  }

  function saveEdit(key: string, result: BillEditResult) {
    setOverrides((previous) => {
      const next = { ...previous }
      if (result.override === null) delete next[key]
      else next[key] = result.override
      saveBillOverrides(next)
      return next
    })
    closeEdit()
  }

  function deleteBill(key: string) {
    setOverrides((previous) => {
      const next = { ...previous, [key]: { ...previous[key], dismissed: true } }
      saveBillOverrides(next)
      return next
    })
  }

  function restoreDismissed(key: string) {
    setOverrides((previous) => {
      const record = previous[key]
      if (!record) return previous
      const rest: BillOverride = {}
      if (record.amountMinor !== undefined) rest.amountMinor = record.amountMinor
      if (record.dayOfMonth !== undefined) rest.dayOfMonth = record.dayOfMonth
      const next = { ...previous }
      if (Object.keys(rest).length === 0) delete next[key]
      else next[key] = rest
      saveBillOverrides(next)
      return next
    })
  }

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Bills" />

      <section aria-label="Bill calendar" className="min-w-0">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>{monthLabel(clampedMonth)}</CardTitle>
                <CardDescription>
                  {occurrences.length === 0
                    ? "No bills expected this month."
                    : `Month total ${formatBillMoney(totalMinor)} across ${occurrences.length} bill${occurrences.length === 1 ? "" : "s"}${
                        overdueCount > 0 ? ` · ${overdueCount} overdue` : ""
                      }.`}
                </CardDescription>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous month"
                  disabled={!prevEnabled}
                  onClick={() => setViewedMonth(clampMonthKey(prevMonth, bounds))}
                  className="grid min-h-11 min-w-11 place-items-center rounded-lg px-2 text-sm font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span aria-hidden="true">←</span>
                </button>
                <p
                  aria-hidden="true"
                  className="min-w-28 text-center text-sm font-semibold tabular-nums"
                >
                  {monthLabel(clampedMonth)}
                </p>
                <button
                  type="button"
                  aria-label="Next month"
                  disabled={!nextEnabled}
                  onClick={() => setViewedMonth(clampMonthKey(nextMonth, bounds))}
                  className="grid min-h-11 min-w-11 place-items-center rounded-lg px-2 text-sm font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span aria-hidden="true">→</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewedMonth(clampMonthKey(currentMonth, bounds))}
                  disabled={clampedMonth === currentMonth}
                  className="ml-1 min-h-11 rounded-lg px-3 text-sm font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Today
                </button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {subscriptions.subscriptions.length === 0 ? (
              <div className="grid gap-2 py-6 text-center">
                <p className="font-medium">No recurring bills detected yet</p>
                <p className="text-sm text-muted-foreground">
                  Import transactions and charges that repeat on a steady cadence will appear here.
                </p>
                <p>
                  <Link to="/imports" className="text-sm font-medium underline underline-offset-4">
                    Import transactions
                  </Link>
                </p>
              </div>
            ) : occurrences.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No bills expected between {start} and {end}.
              </p>
            ) : (
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[42rem] table-fixed border-collapse">
                  <caption className="sr-only">Bills for {monthLabel(clampedMonth)}</caption>
                  <thead>
                    <tr>
                      {WEEKDAY_HEADERS.map((day) => (
                        <th
                          key={day}
                          scope="col"
                          className="px-1 py-1 text-center text-xs font-medium text-muted-foreground"
                        >
                          {day}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {weeks.map((week) => (
                      <tr key={week.key}>
                        {week.cells.map((cell) =>
                          cell.date === null ? (
                            <td key={cell.id} aria-hidden="true" />
                          ) : (
                            <DayCell
                              key={cell.id}
                              date={cell.date}
                              bills={byDate.get(cell.date) ?? []}
                              isToday={cell.date === today}
                              onEdit={openEdit}
                              onDelete={deleteBill}
                            />
                          ),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {dismissedSubs.length > 0 ? (
              <div className="mt-4 rounded-lg border p-3">
                <h3 className="text-sm font-medium">Deleted bills</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Deleted bills stay off the calendar and out of its totals until restored.
                </p>
                <ul className="mt-2 grid gap-1">
                  {dismissedSubs.map((subscription) => (
                    <li
                      key={subscription.key}
                      className="flex items-center justify-between gap-2 text-sm"
                    >
                      <span data-private-name className="min-w-0 flex-1 truncate">
                        {subscription.displayName}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Restore ${subscription.displayName} bill`}
                        onClick={() => restoreDismissed(subscription.key)}
                      >
                        Restore
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="mt-4 text-xs text-muted-foreground">
              Projected from {subscriptions.subscriptions.length} detected recurring merchant
              {subscriptions.subscriptions.length === 1 ? "" : "s"} for{" "}
              {toMonthKey(today) === clampedMonth ? "the current month" : monthLabel(clampedMonth)};
              months run {bounds.min} to {bounds.max}
              {transferHiddenCount > 0
                ? ` · ${transferHiddenCount} hidden as transfer${transferHiddenCount === 1 ? "" : "s"}`
                : ""}
              {dismissedCount > 0 ? ` · ${dismissedCount} deleted` : ""}. Bills more than{" "}
              {OVERDUE_TOLERANCE_DAYS} days past their expected date are marked overdue.
            </p>
          </CardContent>
        </Card>
      </section>
      {/* bill-creep anchor: creep list lives on Bills below the calendar. */}
      <BillCreepSection transactions={transactions} />
      {editingSubscription ? (
        <BillEditDialog
          subscription={editingSubscription}
          override={overrides[editingSubscription.key]}
          onSave={(result) => saveEdit(editingSubscription.key, result)}
          onClose={closeEdit}
        />
      ) : null}
    </div>
  )
}
