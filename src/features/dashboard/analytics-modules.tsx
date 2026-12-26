import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import type { ReactNode } from "react"
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { Transaction } from "@/domain/models"
import { spendingAmountMinor } from "@/domain/spending"
import { loadBillOverrides } from "@/features/bill-calendar/overrides"
import { CategoryName } from "@/features/categories/category-icon"
import { detectSubscriptions } from "@/features/subscriptions/detect"
import type { TransactionViewFilters } from "@/features/transactions/filtering"
import { listTrips } from "@/features/trips/store"
import { summarizeTrips } from "@/features/trips/summary"

import { categoryChanges, spendingPace, spendingPatterns } from "./analytics"
import { inWindow, periodWindows, topMerchants } from "./category-focus"
import { formatMoney } from "./format"

type Range = { startDate: string; endDate: string }
type Scope = Partial<TransactionViewFilters>

function Module({
  title,
  description,
  empty,
  children,
}: {
  title: string
  description?: ReactNode
  /** Shown instead of the content when there is nothing to draw. */
  empty?: string | false
  children?: ReactNode
}) {
  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {empty ? <p className="text-sm text-muted-foreground">{empty}</p> : children}
      </CardContent>
    </Card>
  )
}

/** A labelled bar whose length is its share of the largest value. */
function BarRow({
  label,
  detail,
  value,
  max,
}: {
  label: ReactNode
  detail?: string
  value: number
  max: number
}) {
  return (
    <li className="grid min-w-0 grid-cols-1 gap-1 text-sm">
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0 tabular-nums">
          {detail ? <span className="mr-2 text-xs text-muted-foreground">{detail}</span> : null}
          {formatMoney(value)}
        </span>
      </span>
      <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span
          className="block h-full rounded-full bg-(--chart-expense)"
          style={{ width: `${max > 0 ? Math.max(1, (value / max) * 100) : 0}%` }}
        />
      </span>
    </li>
  )
}

export function SpendingPaceModule({
  allDates,
  range,
  latestDate,
}: {
  allDates: readonly Transaction[]
  range: Range
  latestDate: string
}) {
  const windows = periodWindows(range, latestDate)
  const points = windows
    ? spendingPace(allDates, windows.current, windows.previous, latestDate)
    : []
  const now = points.findLast((point) => point.current !== null)
  const then = now ? points[now.day - 1]?.previous : null
  const difference = now?.current != null && then != null ? now.current - then : null
  return (
    <Module
      title="Spending pace"
      description={
        difference === null
          ? "Running total against the period before."
          : `${formatMoney(Math.abs(difference))} ${difference > 0 ? "more" : "less"} than at this point last period.`
      }
      empty={!points.some((point) => point.current || point.previous) && "No spending to compare."}
    >
      <p className="mb-2 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-(--chart-expense)" aria-hidden="true" /> This period
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-muted-foreground" /> Previous
        </span>
      </p>
      <div className="h-56" data-private-chart>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 4, right: 8, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={12} minTickGap={24} />
            <YAxis
              width={72}
              tickLine={false}
              axisLine={false}
              fontSize={12}
              tickFormatter={(value: number) => formatMoney(value)}
            />
            <Tooltip
              formatter={(value) => formatMoney(Number(value))}
              labelFormatter={(day) => `Day ${Number(day)}`}
              contentStyle={{
                background: "var(--card)",
                border: "1px solid var(--border)",
                borderRadius: 8,
              }}
            />
            <Line
              dataKey="previous"
              name="Previous"
              stroke="var(--muted-foreground)"
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={false}
            />
            <Line
              dataKey="current"
              name="This period"
              stroke="var(--chart-expense)"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Module>
  )
}

export function CategoryChangesModule({
  allDates,
  range,
  latestDate,
}: {
  allDates: readonly Transaction[]
  range: Range
  latestDate: string
}) {
  const windows = periodWindows(range, latestDate)
  const changes = windows
    ? categoryChanges(inWindow(allDates, windows.current), inWindow(allDates, windows.previous))
    : []
  return (
    <Module
      title="What changed"
      description="Biggest moves by category against the period before."
      empty={changes.length === 0 && "No change to report."}
    >
      <ul className="divide-y">
        {changes.map((change) => (
          <li key={change.category} className="flex justify-between gap-3 py-2 text-sm">
            <Link
              to="/transactions"
              search={{
                category: change.category,
                from: windows!.current[0],
                to: windows!.current[1],
              }}
              className="min-w-0 truncate underline-offset-4 hover:underline"
            >
              <CategoryName category={change.category} />
            </Link>
            <span className="shrink-0 text-right tabular-nums">
              <span className={change.changeMinor > 0 ? "text-destructive" : "text-positive"}>
                {change.changeMinor > 0 ? "↑" : "↓"} {formatMoney(Math.abs(change.changeMinor))}
              </span>
              <span className="block text-xs text-muted-foreground">
                {formatMoney(change.previousMinor)} → {formatMoney(change.currentMinor)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Module>
  )
}

export function TopMerchantsModule({
  transactions,
  scope,
}: {
  transactions: readonly Transaction[]
  scope: Scope
}) {
  // Transfers and investments leave the account but are not spending.
  const merchants = topMerchants(
    transactions.filter((row) => spendingAmountMinor(row) > 0),
    "spent",
    8,
  )
  const max = merchants[0]?.amountMinor ?? 0
  return (
    <Module title="Top merchants" empty={merchants.length === 0 && "No spending in this period."}>
      <ul className="grid grid-cols-1 gap-3">
        {merchants.map((item) => (
          <BarRow
            key={item.merchant}
            label={
              <Link
                data-private-name
                to="/transactions"
                search={{ ...scope, search: item.merchant }}
                className="underline-offset-4 hover:underline"
              >
                {item.merchant}
              </Link>
            }
            detail={`${item.count}×`}
            value={item.amountMinor}
            max={max}
          />
        ))}
      </ul>
    </Module>
  )
}

export function LargestPurchasesModule({ transactions }: { transactions: readonly Transaction[] }) {
  const largest = transactions
    .map((row) => ({ row, amount: spendingAmountMinor(row) }))
    .filter((item) => item.amount > 0)
    .toSorted((left, right) => right.amount - left.amount)
    .slice(0, 6)
  return (
    <Module title="Largest purchases" empty={largest.length === 0 && "No spending in this period."}>
      <ul className="divide-y">
        {largest.map(({ row, amount }) => (
          <li key={row.id} className="flex justify-between gap-3 py-2 text-sm">
            <span className="min-w-0">
              <Link
                data-private-name
                to="/transactions/$transactionId"
                params={{ transactionId: row.id }}
                className="block truncate font-medium underline-offset-4 hover:underline"
              >
                {row.description}
              </Link>
              <span className="text-xs text-muted-foreground">
                {row.date} · {row.category || "Uncategorized"}
              </span>
            </span>
            <span className="shrink-0 font-medium tabular-nums">{formatMoney(amount)}</span>
          </li>
        ))}
      </ul>
    </Module>
  )
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

export function SpendingPatternsModule({
  transactions,
  range,
}: {
  transactions: readonly Transaction[]
  range: Range
}) {
  const patterns = spendingPatterns(transactions, range)
  const max = Math.max(0, ...(patterns?.weekdays ?? []))
  return (
    <Module title="Spending habits" empty={!patterns && "No spending in this period."}>
      {patterns && (
        <div className="grid gap-4">
          <dl className="grid grid-cols-2 gap-3">
            {[
              ["Average per day", formatMoney(patterns.perDayMinor)],
              ["Average per month", formatMoney(patterns.perMonthMinor)],
              ["Typical purchase", formatMoney(patterns.medianMinor)],
              ["No-spend days", `${patterns.quietDays} of ${patterns.days}`],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <ul className="grid gap-2" aria-label="Spending by weekday">
            {patterns.weekdays.map((value, index) => (
              <BarRow key={WEEKDAYS[index]} label={WEEKDAYS[index]} value={value} max={max} />
            ))}
          </ul>
        </div>
      )}
    </Module>
  )
}

export function RecurringModule({
  transactions,
  latestDate,
}: {
  transactions: readonly Transaction[]
  latestDate: string
}) {
  const overrides = loadBillOverrides()
  const active = detectSubscriptions(transactions.filter((row) => spendingAmountMinor(row) > 0))
    .subscriptions.filter((item) => {
      if (overrides[item.key]?.dismissed) return false
      // Quiet for two cycles means it has most likely stopped.
      const quietDays = (Date.parse(latestDate) - Date.parse(item.lastDate)) / 86_400_000
      return quietDays <= item.medianIntervalDays * 2
    })
    .toSorted((left, right) => right.monthlyBurnMinor - left.monthlyBurnMinor)
  const total = active.reduce((sum, item) => sum + item.monthlyBurnMinor, 0)
  const max = active[0]?.monthlyBurnMinor ?? 0
  return (
    <Module
      title="Recurring charges"
      description={
        active.length > 0
          ? `About ${formatMoney(total)} a month across ${active.length}.`
          : undefined
      }
      empty={active.length === 0 && "No repeating charges found."}
    >
      <ul className="grid grid-cols-1 gap-3">
        {active.slice(0, 8).map((item) => (
          <BarRow
            key={item.key}
            label={<span data-private-name>{item.displayName}</span>}
            detail={item.cadence}
            value={item.monthlyBurnMinor}
            max={max}
          />
        ))}
      </ul>
      <Link to="/bills" className="mt-3 inline-block text-sm underline underline-offset-4">
        Manage bills
      </Link>
    </Module>
  )
}

export function TripsModule({
  transactions,
  range,
}: {
  transactions: readonly Transaction[]
  range: Range
}) {
  const trips = useLiveQuery(() => listTrips(), [])
  const shown = summarizeTrips(transactions, trips ?? [])
    .filter(
      (item) =>
        item.totalMinor > 0 &&
        (!range.startDate || item.trip.endDate >= range.startDate) &&
        (!range.endDate || item.trip.startDate <= range.endDate),
    )
    .toSorted((left, right) => right.totalMinor - left.totalMinor)
  const total = shown.reduce((sum, item) => sum + item.totalMinor, 0)
  const max = shown[0]?.totalMinor ?? 0
  return (
    <Module
      title="Trips"
      description={
        shown.length > 0
          ? `${formatMoney(total)} across ${shown.length} trip${shown.length === 1 ? "" : "s"}.`
          : undefined
      }
      empty={shown.length === 0 && "No trip costs in this period."}
    >
      <ul className="grid grid-cols-1 gap-3">
        {shown.slice(0, 6).map((item) => (
          <BarRow
            key={item.trip.id}
            label={
              <Link
                data-private-name
                to="/trips/$tripId"
                params={{ tripId: item.trip.id }}
                className="underline-offset-4 hover:underline"
              >
                {item.trip.name}
              </Link>
            }
            detail={item.trip.startDate.slice(0, 7)}
            value={item.totalMinor}
            max={max}
          />
        ))}
      </ul>
      <Link to="/trips" className="mt-3 inline-block text-sm underline underline-offset-4">
        All trips
      </Link>
    </Module>
  )
}
