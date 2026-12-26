import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from "recharts"

import { BarList } from "@/components/ui/bar-list"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { SectionCard } from "@/components/ui/section-card"
import { StatTile } from "@/components/ui/stat-tile"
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
import { TransactionRows } from "./transaction-rows"

type Range = { startDate: string; endDate: string }
type Scope = Partial<TransactionViewFilters>

const paceConfig = {
  current: { label: "This period", color: "var(--chart-expense)" },
  previous: { label: "Previous", color: "var(--muted-foreground)" },
} satisfies ChartConfig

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
    <SectionCard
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
      <ChartContainer config={paceConfig} className="h-56 min-h-0">
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 320, height: 224 }}
        >
          <LineChart data={points} margin={{ top: 4, right: 8, left: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis
              className="money-axis"
              width={72}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => formatMoney(value)}
            />
            <ChartTooltip
              content={<ChartTooltipContent valueFormatter={(value) => formatMoney(value)} />}
            />
            <Line
              dataKey="previous"
              name="Previous"
              stroke={paceConfig.previous.color}
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={false}
            />
            <Line
              dataKey="current"
              name="This period"
              stroke={paceConfig.current.color}
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartContainer>
    </SectionCard>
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
    <SectionCard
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
    </SectionCard>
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
  return (
    <SectionCard
      title="Top merchants"
      empty={merchants.length === 0 && "No spending in this period."}
    >
      <BarList
        items={merchants.map((item) => ({
          key: item.merchant,
          label: (
            <Link
              data-private-name
              to="/transactions"
              search={{ ...scope, search: item.merchant }}
              className="underline-offset-4 hover:underline"
            >
              {item.merchant}
            </Link>
          ),
          detail: `${item.count}×`,
          value: item.amountMinor,
          valueLabel: formatMoney(item.amountMinor),
        }))}
      />
    </SectionCard>
  )
}

export function LargestPurchasesModule({ transactions }: { transactions: readonly Transaction[] }) {
  const largest = transactions
    .map((row) => ({ transaction: row, amountMinor: spendingAmountMinor(row) }))
    .filter((item) => item.amountMinor > 0)
    .toSorted((left, right) => right.amountMinor - left.amountMinor)
    .slice(0, 6)
  return (
    <SectionCard
      title="Largest purchases"
      empty={largest.length === 0 && "No spending in this period."}
    >
      <TransactionRows
        rows={largest}
        meta={(row) => `${row.date} · ${row.category || "Uncategorized"}`}
      />
    </SectionCard>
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
  return (
    <SectionCard title="Spending habits" empty={!patterns && "No spending in this period."}>
      {patterns && (
        <div className="grid gap-4">
          <dl className="grid grid-cols-2 gap-3">
            {[
              ["Average per day", formatMoney(patterns.perDayMinor)],
              ["Average per month", formatMoney(patterns.perMonthMinor)],
              ["Typical purchase", formatMoney(patterns.medianMinor)],
              ["No-spend days", `${patterns.quietDays} of ${patterns.days}`],
            ].map(([label, value]) => (
              <StatTile key={label} label={label!} value={value!} />
            ))}
          </dl>
          <BarList
            label="Spending by weekday"
            items={patterns.weekdays.map((value, index) => ({
              key: WEEKDAYS[index]!,
              label: WEEKDAYS[index],
              value,
              valueLabel: formatMoney(value),
            }))}
          />
        </div>
      )}
    </SectionCard>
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
  return (
    <SectionCard
      title="Recurring charges"
      description={
        active.length > 0
          ? `About ${formatMoney(total)} a month across ${active.length}.`
          : undefined
      }
      empty={active.length === 0 && "No repeating charges found."}
    >
      <BarList
        items={active.slice(0, 8).map((item) => ({
          key: item.key,
          label: <span data-private-name>{item.displayName}</span>,
          detail: item.cadence,
          value: item.monthlyBurnMinor,
          valueLabel: formatMoney(item.monthlyBurnMinor),
        }))}
      />
      <Link to="/bills" className="mt-3 inline-block text-sm underline underline-offset-4">
        Manage bills
      </Link>
    </SectionCard>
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
  return (
    <SectionCard
      title="Trips"
      description={
        shown.length > 0
          ? `${formatMoney(total)} across ${shown.length} trip${shown.length === 1 ? "" : "s"}.`
          : undefined
      }
      empty={shown.length === 0 && "No trip costs in this period."}
    >
      <BarList
        items={shown.slice(0, 6).map((item) => ({
          key: item.trip.id,
          label: (
            <Link
              data-private-name
              to="/trips/$tripId"
              params={{ tripId: item.trip.id }}
              className="underline-offset-4 hover:underline"
            >
              {item.trip.name}
            </Link>
          ),
          detail: item.trip.startDate.slice(0, 7),
          value: item.totalMinor,
          valueLabel: formatMoney(item.totalMinor),
        }))}
      />
      <Link to="/trips" className="mt-3 inline-block text-sm underline underline-offset-4">
        All trips
      </Link>
    </SectionCard>
  )
}
