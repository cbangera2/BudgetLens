import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { SlidersHorizontal, Upload, X } from "lucide-react"
import { Popover } from "radix-ui"
import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader, PageLayout } from "@/components/ui/page-header"
import { Select } from "@/components/ui/select"
import { repositories } from "@/db/repositories"
import type { BudgetGoal, Transaction, WealthSnapshot } from "@/domain/models"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { CategoryName } from "@/features/categories/category-icon"
import { useCategoryStyles } from "@/features/categories/store"
import { ChartWorkspace } from "@/features/charts/chart-workspace"
import {
  EditableChartRenderer,
  type ChartDataRow,
  type ChartPresentationSettings,
} from "@/features/charts/render"
import { DashboardCustomizer, type DashboardModuleId } from "@/features/dashboard/customization"
import { onlyActiveTransactions } from "@/features/splits/splits"
import type { TransactionViewFilters } from "@/features/transactions/filtering"
import { YearReviewSection } from "@/features/year-review/year-review-section"
import { usePreference, writePreference } from "@/lib/preference"

import {
  CategoryChangesModule,
  LargestPurchasesModule,
  RecurringModule,
  SpendingPaceModule,
  SpendingPatternsModule,
  TopMerchantsModule,
  TripsModule,
} from "./analytics-modules"
import {
  calculateBudgetProgress,
  calculateCategorySpending,
  calculateMetrics,
  calculateMonthlyCashFlow,
} from "./calculations"
import { CashFlowSankey } from "./cashflow-sankey"
import { CategoryFocusView } from "./category-focus-view"
import { formatMoney, formatMonth } from "./format"
import { MetricsStrip } from "./metrics-strip"
import { PeriodSwitcher } from "./period-switcher"
import { SpendingBreakdown } from "./spending-breakdown"

function today(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function BudgetsWidget({
  goals,
  transactions,
}: {
  goals: readonly BudgetGoal[]
  transactions: readonly Transaction[]
}) {
  const progress = goals
    .slice(0, 5)
    .map((goal) => calculateBudgetProgress(goal, transactions, today()))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Budget progress</CardTitle>
      </CardHeader>
      <CardContent>
        {progress.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Create a budget goal to track category spending.{" "}
            <Link to="/budgets" className="text-primary underline underline-offset-4">
              Create your first goal
            </Link>
          </p>
        ) : (
          <ul className="grid gap-3">
            {progress.map((item) => (
              <li key={item.goal.id} className="flex items-center justify-between gap-4 text-sm">
                <span>
                  <Link
                    to="/transactions"
                    search={{ category: item.goal.category }}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    <CategoryName category={item.goal.category} />
                  </Link>{" "}
                  <span className="text-muted-foreground">({item.goal.period})</span>
                </span>
                <Badge variant={item.status === "on-track" ? "secondary" : "outline"}>
                  {Math.round(item.progress * 100)}% · {formatMoney(item.spentMinor)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function RecentWidget({ transactions }: { transactions: readonly Transaction[] }) {
  const recent = transactions.toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, 6)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent transactions</CardTitle>
      </CardHeader>
      <CardContent>
        {recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No activity yet.{" "}
            <Link to="/imports" className="text-primary underline underline-offset-4">
              Upload a CSV file to get started
            </Link>
          </p>
        ) : (
          <ul className="divide-y">
            {recent.map((transaction) => (
              <li className="flex justify-between gap-4 py-3 text-sm" key={transaction.id}>
                <span>
                  <Link
                    data-private-name
                    to="/transactions/$transactionId"
                    params={{ transactionId: transaction.id }}
                    className="block font-medium underline-offset-4 hover:underline"
                  >
                    {transaction.description}
                  </Link>
                  <span className="text-xs text-muted-foreground">
                    {transaction.date} ·{" "}
                    {transaction.category ? (
                      <Link
                        to="/transactions"
                        search={{ category: transaction.category }}
                        className="underline-offset-4 hover:underline"
                      >
                        <CategoryName category={transaction.category} />
                      </Link>
                    ) : (
                      "Uncategorized"
                    )}
                  </span>
                </span>
                <span className="font-medium tabular-nums">
                  {formatMoney(
                    normalizeTransactionAmountMinor(
                      transaction.amountMinor,
                      transaction.transactionType,
                    ),
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

const currencyMetric = (value: number) => formatMoney(Math.round(value * 100))

function presentation(
  kind: ChartPresentationSettings["kind"],
  metricKeys: string[],
  overrides: Partial<ChartPresentationSettings> = {},
): ChartPresentationSettings {
  return {
    kind,
    barDirection: "vertical",
    metricKeys,
    palette: "default",
    labelDisplay: "none",
    labelColor: "#475569",
    legend: "bottom",
    grid: "horizontal",
    pieLabelPosition: "outside",
    areaFill: "gradient",
    animationDuration: 400,
    size: "medium",
    height: 300,
    width: { mode: "auto" },
    ...overrides,
  }
}

const financialChartMetrics = [
  {
    key: "income",
    label: "Income",
    color: "var(--chart-income)",
    formatValue: currencyMetric,
  },
  {
    key: "expenses",
    label: "Expenses",
    color: "var(--chart-expense)",
    formatValue: currencyMetric,
  },
  {
    key: "savings",
    label: "Savings",
    color: "var(--chart-savings)",
    formatValue: currencyMetric,
  },
] as const

function TotalMetricsWidget({ transactions }: { transactions: readonly Transaction[] }) {
  const totals = calculateMetrics(transactions)
  const data: ChartDataRow[] = [
    {
      id: "totals",
      label: "Selected period",
      values: {
        income: totals.incomeMinor / 100,
        expenses: totals.expenseMinor / 100,
        savings: totals.savingsMinor / 100,
      },
    },
  ]
  return (
    <EditableChartRenderer
      storageKey="budgetlens.chart.totals.v1"
      title="Total metrics"
      description="Income, expenses, and savings for the current dashboard filters."
      data={data}
      metrics={financialChartMetrics}
      initialSettings={presentation("bar", ["income", "expenses", "savings"], {
        labelDisplay: "value",
        grid: "none",
      })}
    />
  )
}

function MonthlyTrendsWidget({
  transactions,
  allDates,
}: {
  transactions: readonly Transaction[]
  allDates: readonly Transaction[]
}) {
  // A single month is not a trend, so show the year leading up to it.
  const chosen = calculateMonthlyCashFlow(transactions)
  const only = chosen.length === 1 ? chosen[0]!.month : null
  const points = only
    ? calculateMonthlyCashFlow(allDates)
        .filter((point) => point.month <= only)
        .slice(-12)
    : chosen
  const data = points.map((point) => ({
    id: point.month,
    label: formatMonth(point.month),
    values: {
      income: point.incomeMinor / 100,
      expenses: point.expenseMinor / 100,
      savings: point.savingsMinor / 100,
    },
  }))
  return (
    <EditableChartRenderer
      storageKey="budgetlens.chart.monthly-trends.v1"
      title="Monthly trends"
      description="Income, expenses, and savings by month."
      data={data}
      metrics={financialChartMetrics}
      initialSettings={presentation("area", ["income", "expenses", "savings"], {
        size: "large",
      })}
    />
  )
}

const SPENDING_VIEW_KEY = "budgetlens.spending-view.v1"

function CategoryModule({
  transactions,
  scope,
}: {
  transactions: readonly Transaction[]
  scope: Partial<TransactionViewFilters>
}) {
  if (usePreference(SPENDING_VIEW_KEY) !== "chart") {
    return (
      <SpendingBreakdown
        transactions={transactions}
        scope={scope}
        onCustomize={() => writePreference(SPENDING_VIEW_KEY, "chart")}
      />
    )
  }
  return (
    <div className="grid gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="justify-self-end"
        onClick={() => writePreference(SPENDING_VIEW_KEY, null)}
      >
        Donut and table
      </Button>
      <CategoryChartWidget transactions={transactions} />
    </div>
  )
}

function CategoryChartWidget({ transactions }: { transactions: readonly Transaction[] }) {
  const { colorFor } = useCategoryStyles()
  const data = calculateCategorySpending(transactions)
    .slice(0, 10)
    .map((category) => ({
      id: category.category,
      label: category.category,
      color: colorFor(category.category),
      values: { expenses: category.amountMinor / 100 },
    }))
  return (
    <EditableChartRenderer
      storageKey="budgetlens.chart.spending-by-category.v1"
      title="Spending by category"
      description="Distribution of expenses matching the current filters."
      data={data}
      metrics={[financialChartMetrics[1]]}
      initialSettings={presentation("pie", ["expenses"], {
        grid: "none",
        labelDisplay: "percent",
        pieLabelPosition: "outside",
      })}
    />
  )
}

function NetWorthWidget({ wealth }: { wealth: readonly WealthSnapshot[] }) {
  const netWorth = wealth.findLast((item) => item.series === "netWorth")
  const investments = wealth.findLast((item) => item.series === "investment")
  return (
    <Card>
      <CardHeader>
        <CardTitle>Net-worth summary</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-sm text-muted-foreground">Net worth</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {netWorth ? formatMoney(netWorth.valueMinor) : "No data"}
          </p>
          {netWorth && <p className="text-xs text-muted-foreground">{netWorth.date}</p>}
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Investments</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {investments ? formatMoney(investments.valueMinor) : "No data"}
          </p>
          {investments && <p className="text-xs text-muted-foreground">{investments.date}</p>}
        </div>
        <Link
          className="text-sm font-medium text-primary underline underline-offset-4"
          to="/net-worth"
        >
          Open wealth dashboard
        </Link>
      </CardContent>
    </Card>
  )
}

function ImportWidget() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Import data</CardTitle>
        <CardDescription>Add transactions, net worth, or investment history.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link to="/imports">
            <Upload className="size-4" /> Open imports
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}

export interface DashboardFilters {
  query: string
  category: string
  transactionType: string
  startDate: string
  endDate: string
}

const defaultFilters: DashboardFilters = {
  query: "",
  category: "",
  transactionType: "",
  startDate: "",
  endDate: "",
}

function filterDashboardTransactions(
  transactions: readonly Transaction[],
  filters: DashboardFilters,
): Transaction[] {
  const query = filters.query.trim().toLocaleLowerCase()
  return transactions.filter(
    (transaction) =>
      (!filters.startDate || transaction.date >= filters.startDate) &&
      (!filters.endDate || transaction.date <= filters.endDate) &&
      (!filters.category || transaction.category === filters.category) &&
      (!filters.transactionType || transaction.transactionType === filters.transactionType) &&
      (!query ||
        [
          transaction.description,
          transaction.category,
          transaction.accountName,
          transaction.provider,
        ]
          .filter((value): value is string => typeof value === "string")
          .some((value) => value.toLocaleLowerCase().includes(query))),
  )
}

const ALL_CATEGORIES = "__all_categories__"
const ALL_TRANSACTION_TYPES = "__all_transaction_types__"

export function DashboardFilterPanel({
  transactions,
  filters,
  onChange,
}: {
  transactions: readonly Transaction[]
  filters: DashboardFilters
  onChange: (filters: DashboardFilters) => void
}) {
  const categories = [
    ...new Set(
      transactions
        .map((transaction) => transaction.category)
        .filter((value): value is string => Boolean(value)),
    ),
  ].toSorted()
  const transactionTypes = [
    ...new Set(
      transactions
        .map((transaction) => transaction.transactionType)
        .filter((value): value is string => Boolean(value)),
    ),
  ].toSorted()
  const patch = (changes: Partial<DashboardFilters>) => onChange({ ...filters, ...changes })
  const hasActiveFilters = Object.values(filters).some(Boolean)

  return (
    <section aria-label="Dashboard filters" className="grid gap-2">
      <div>
        <Label className="sr-only" htmlFor="dashboard-search">
          Search
        </Label>
        <Input
          id="dashboard-search"
          type="search"
          value={filters.query}
          placeholder="Search merchant, category, account…"
          onChange={(event) => patch({ query: event.target.value })}
        />
      </div>
      <Select
        id="dashboard-category"
        aria-label="Category"
        value={filters.category || ALL_CATEGORIES}
        onValueChange={(value) => patch({ category: value === ALL_CATEGORIES ? "" : value })}
        options={[
          { value: ALL_CATEGORIES, label: "All categories" },
          ...categories.map((category) => ({ value: category, label: category })),
        ]}
      />
      <Select
        id="dashboard-type"
        aria-label="Transaction type"
        value={filters.transactionType || ALL_TRANSACTION_TYPES}
        onValueChange={(value) =>
          patch({ transactionType: value === ALL_TRANSACTION_TYPES ? "" : value })
        }
        options={[
          { value: ALL_TRANSACTION_TYPES, label: "All types" },
          ...transactionTypes.map((type) => ({ value: type, label: type })),
        ]}
      />
      <div className="grid grid-cols-2 gap-2">
        <DatePicker
          id="dashboard-start"
          aria-label="Start date"
          value={filters.startDate}
          placeholder="Start date"
          onChange={(startDate) => patch({ startDate })}
        />
        <DatePicker
          id="dashboard-end"
          aria-label="End date"
          value={filters.endDate}
          placeholder="End date"
          onChange={(endDate) => patch({ endDate })}
        />
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-end"
        disabled={!hasActiveFilters}
        onClick={() => onChange(defaultFilters)}
      >
        Reset
      </Button>
    </section>
  )
}

const periodDate = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})

/** The dates being shown: the chosen bounds, else the span of the data. */
function periodLabel(transactions: readonly Transaction[], filters: DashboardFilters): string {
  const dates = transactions.map((transaction) => transaction.date).toSorted()
  const from = filters.startDate || dates[0]
  const to = filters.endDate || dates.at(-1)
  if (!from || !to) return "No activity in this period"
  const format = (date: string) => {
    const time = Date.parse(`${date}T00:00:00Z`)
    return Number.isNaN(time) ? date : periodDate.format(time)
  }
  return `${format(from)} – ${format(to)}`
}

export function DashboardPage({
  notice,
  extraModules,
}: {
  notice?: React.ReactNode
  /** Self-loading sections owned by other features. */
  extraModules?: Partial<Record<DashboardModuleId, React.ReactNode>>
}) {
  const data = useLiveQuery(
    async () =>
      Promise.all([
        repositories.transactions.list(),
        repositories.budgets.list(),
        repositories.wealth.list(),
      ]),
    [],
  )
  const [filters, setFilters] = useState(defaultFilters)
  if (!data) return <output>Loading overview…</output>
  const [allTransactions, goals, wealth] = data
  // A split purchase counts through its parts, never the original row as well.
  const transactions = onlyActiveTransactions(allTransactions)
  const visibleTransactions = filterDashboardTransactions(transactions, filters)
  const withoutDates = filterDashboardTransactions(transactions, {
    ...filters,
    startDate: "",
    endDate: "",
  })

  const scope: Partial<TransactionViewFilters> = {
    search: filters.query,
    transactionType: filters.transactionType,
    from: filters.startDate,
    to: filters.endDate,
  }

  const latestDate = transactions.reduce((max, row) => (row.date > max ? row.date : max), "")
  const compared = { allDates: withoutDates, range: filters, latestDate }

  const modules: Record<DashboardModuleId, React.ReactNode> = {
    spendingPace: <SpendingPaceModule {...compared} />,
    categoryChanges: <CategoryChangesModule {...compared} />,
    topMerchants: <TopMerchantsModule transactions={visibleTransactions} scope={scope} />,
    largestPurchases: <LargestPurchasesModule transactions={visibleTransactions} />,
    habits: <SpendingPatternsModule transactions={visibleTransactions} range={filters} />,
    recurring: <RecurringModule transactions={withoutDates} latestDate={latestDate} />,
    trips: <TripsModule transactions={transactions} range={filters} />,
    metrics: (
      <MetricsStrip transactions={visibleTransactions} allDates={withoutDates} range={filters} />
    ),
    safeToSpend: extraModules?.safeToSpend ?? null,
    customCharts: <ChartWorkspace transactions={visibleTransactions} wealth={wealth} />,
    cashflow: <CashFlowSankey transactions={visibleTransactions} scope={scope} />,
    categories: <CategoryModule transactions={visibleTransactions} scope={scope} />,
    totals: <TotalMetricsWidget transactions={visibleTransactions} />,
    monthlyTrends: (
      <MonthlyTrendsWidget transactions={visibleTransactions} allDates={withoutDates} />
    ),
    transactions: <RecentWidget transactions={visibleTransactions} />,
    budgetGoals: <BudgetsWidget goals={goals} transactions={visibleTransactions} />,
    imports: <ImportWidget />,
    netWorth: <NetWorthWidget wealth={wealth} />,
    yearReview: <YearReviewSection transactions={visibleTransactions} wealth={wealth} />,
    forecast: extraModules?.forecast ?? null,
    insights: extraModules?.insights ?? null,
  }

  const activeCount = Object.values(filters).filter(Boolean).length
  const chips = [
    filters.query && { key: "query", label: `“${filters.query}”`, clear: { query: "" } },
    filters.category && { key: "category", label: filters.category, clear: { category: "" } },
    filters.transactionType && {
      key: "type",
      label: filters.transactionType,
      clear: { transactionType: "" },
    },
  ].filter((chip) => !!chip)

  const header = (actions?: React.ReactNode) => (
    <PageHeader
      title="Overview"
      meta={periodLabel(visibleTransactions, filters)}
      controls={
        <>
          {actions}
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button type="button" variant="outline">
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                <span>Filters{activeCount > 0 ? ` (${activeCount})` : ""}</span>
              </Button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="end"
                sideOffset={4}
                className="z-50 max-h-(--radix-popover-content-available-height) w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border bg-card p-3 text-card-foreground shadow-lg outline-none"
              >
                <DashboardFilterPanel
                  transactions={transactions}
                  filters={filters}
                  onChange={setFilters}
                />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <PeriodSwitcher
          range={filters}
          latestDate={latestDate || today()}
          today={today()}
          onChange={(range) => setFilters({ ...filters, ...range })}
        />
        {chips.map((chip) => (
          <Button
            key={chip.key}
            type="button"
            variant="secondary"
            size="sm"
            className="max-w-full rounded-full"
            aria-label={`Remove filter ${chip.label}`}
            onClick={() => setFilters({ ...filters, ...chip.clear })}
          >
            <span className="truncate">{chip.label}</span>
            <X className="size-3" aria-hidden="true" />
          </Button>
        ))}
      </div>
    </PageHeader>
  )

  const empty =
    transactions.length === 0 ? (
      <EmptyState
        icon={Upload}
        title="Nothing to show yet"
        action={
          <Button asChild>
            <Link to="/imports">Import transactions</Link>
          </Button>
        }
      >
        Your financial picture, without sending financial data to a server.
      </EmptyState>
    ) : null

  return (
    <PageLayout>
      {filters.category ? (
        <>
          {header()}
          <CategoryFocusView
            category={filters.category}
            matched={visibleTransactions}
            inPeriod={filterDashboardTransactions(transactions, { ...filters, category: "" })}
            allDates={withoutDates}
            startDate={filters.startDate}
            endDate={filters.endDate}
          />
          <RecentWidget transactions={visibleTransactions} />
        </>
      ) : (
        <DashboardCustomizer
          renderModule={({ id }) => modules[id]}
          renderHeader={(actions) => (
            <>
              {header(actions)}
              {notice}
              {empty}
            </>
          )}
        />
      )}
    </PageLayout>
  )
}
