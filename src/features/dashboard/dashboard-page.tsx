import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { Upload } from "lucide-react"
import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select } from "@/components/ui/select"
import { repositories } from "@/db/repositories"
import type { BudgetGoal, Transaction, WealthSnapshot } from "@/domain/models"
import { cashFlowKind } from "@/domain/spending"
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
import { cn } from "@/lib/cn"
import { usePreference, writePreference } from "@/lib/preference"

import {
  calculateBudgetProgress,
  calculateCategorySpending,
  calculateMetrics,
  calculateMonthlyCashFlow,
  type FinancialMetrics,
} from "./calculations"
import { CashFlowSankey } from "./cashflow-sankey"
import { inWindow, periodWindows, type PeriodWindows } from "./category-focus"
import { CategoryFocusView } from "./category-focus-view"
import { formatMoney, formatMonth } from "./format"
import { SpendingBreakdown } from "./spending-breakdown"

function today(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

interface Change {
  current: number
  previous: number
  /** Whether going up is good news. */
  upIsGood?: boolean
}

function ChangeLine({ current, previous, upIsGood, label }: Change & { label: string }) {
  const percent = previous === 0 ? null : (current - previous) / Math.abs(previous)
  const direction = percent === null || Math.round(percent * 100) === 0 ? 0 : Math.sign(percent)
  const tone =
    direction === 0 || upIsGood === undefined
      ? "text-muted-foreground"
      : direction > 0 === upIsGood
        ? "text-positive"
        : "text-destructive"
  return (
    <p className="truncate" title={label}>
      <span className={cn("font-medium tabular-nums", tone)}>
        {percent === null
          ? "—"
          : `${direction > 0 ? "↑ " : direction < 0 ? "↓ " : ""}${Math.abs(Math.round(percent * 100))}%`}
      </span>{" "}
      {label}
    </p>
  )
}

function MetricCard({
  label,
  value,
  detail,
  change,
  changeLabel,
  valueClassName,
}: {
  label: string
  value: string
  detail?: string
  change?: Change | undefined
  changeLabel?: string | undefined
  valueClassName?: string
}) {
  return (
    <Card>
      <CardHeader className="p-3 pb-1 sm:p-4 sm:pb-1">
        <CardDescription>{label}</CardDescription>
        <CardTitle className={cn("text-xl tabular-nums sm:text-2xl", valueClassName)}>
          {value}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-3 pt-0 text-xs text-muted-foreground sm:p-4 sm:pt-0">
        {change && changeLabel && <ChangeLine {...change} label={changeLabel} />}
        {detail && <p>{detail}</p>}
      </CardContent>
    </Card>
  )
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
        <CardDescription>Current period goals.</CardDescription>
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
        <CardDescription>Latest activity by date.</CardDescription>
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

const monthName = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" })

function changeLabelFor(windows: PeriodWindows, datesChosen: boolean): string {
  if (datesChosen) return "vs previous period"
  const name = (date: string) => monthName.format(Date.parse(`${date}T00:00:00Z`))
  return `${name(windows.current[0])} vs ${name(windows.previous[0])}`
}

function MetricsModule({
  transactions,
  allDates,
  range,
}: {
  transactions: readonly Transaction[]
  /** Every filter except the date range, for the previous period. */
  allDates: readonly Transaction[]
  range: { startDate: string; endDate: string }
}) {
  const metrics = calculateMetrics(transactions)
  const latestDate = transactions.reduce(
    (latest, row) => (row.date > latest ? row.date : latest),
    "",
  )
  const windows = periodWindows(range, latestDate)
  const now = windows && calculateMetrics(inWindow(allDates, windows.current))
  const before = windows && calculateMetrics(inWindow(allDates, windows.previous))
  const changeLabel =
    windows && before && before.transactionCount > 0
      ? changeLabelFor(windows, Boolean(range.startDate && range.endDate))
      : undefined
  const change = (pick: (of: FinancialMetrics) => number, upIsGood?: boolean) =>
    now && before
      ? {
          current: pick(now),
          previous: pick(before),
          ...(upIsGood === undefined ? {} : { upIsGood }),
        }
      : undefined
  const categories = calculateCategorySpending(transactions)
  // Transfers and investments are not spending, so they stay out of the mean.
  const counted = transactions.filter((transaction) => {
    const kind = cashFlowKind(transaction)
    return kind === "income" || kind === "expense"
  })
  const average =
    counted.length === 0
      ? 0
      : counted.reduce(
          (sum, transaction) =>
            sum +
            Math.abs(
              normalizeTransactionAmountMinor(transaction.amountMinor, transaction.transactionType),
            ),
          0,
        ) / counted.length
  const uniqueMerchants = new Set(transactions.map((transaction) => transaction.description)).size
  return (
    <section aria-label="Financial summary" className="grid gap-3">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricCard
          label="Income"
          value={formatMoney(metrics.incomeMinor)}
          change={change((of) => of.incomeMinor, true)}
          changeLabel={changeLabel}
          valueClassName="text-positive"
        />
        <MetricCard
          label="Expenses"
          value={formatMoney(metrics.expenseMinor)}
          change={change((of) => of.expenseMinor, false)}
          changeLabel={changeLabel}
        />
        <MetricCard
          label="Savings"
          value={formatMoney(metrics.savingsMinor)}
          detail={[
            metrics.savingsRate === null
              ? "No income in this period"
              : `${Math.round(metrics.savingsRate * 100)}% savings rate`,
            metrics.investedMinor !== 0 && `${formatMoney(metrics.investedMinor)} invested`,
          ]
            .filter(Boolean)
            .join(" · ")}
          change={change((of) => of.savingsMinor, true)}
          changeLabel={changeLabel}
          valueClassName={metrics.savingsMinor < 0 ? "text-destructive" : ""}
        />
        <MetricCard
          label="Transactions"
          value={String(metrics.transactionCount)}
          change={change((of) => of.transactionCount)}
          changeLabel={changeLabel}
        />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-3 md:grid-cols-4">
        <SecondaryMetric label="Average transaction" value={formatMoney(average)} />
        <SecondaryMetric
          label="Highest category"
          value={categories[0]?.category ?? "—"}
          detail={categories[0] ? formatMoney(categories[0].amountMinor) : "No expenses"}
        />
        <SecondaryMetric label="Categories used" value={String(categories.length)} />
        <SecondaryMetric label="Unique merchants" value={String(uniqueMerchants)} />
      </dl>
    </section>
  )
}

function SecondaryMetric({
  label,
  value,
  detail,
}: {
  label: string
  value: string
  detail?: string
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm font-semibold tabular-nums" title={value}>
        {value}
        {detail && <span className="ml-1 font-normal text-muted-foreground">{detail}</span>}
      </dd>
    </div>
  )
}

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

function MonthlyTrendsWidget({ transactions }: { transactions: readonly Transaction[] }) {
  const data = calculateMonthlyCashFlow(transactions).map((point) => ({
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
        <CardDescription>Latest imported wealth observations.</CardDescription>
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
  const activeCount = [
    filters.category,
    filters.transactionType,
    filters.startDate,
    filters.endDate,
  ].filter(Boolean).length
  const [expanded, setExpanded] = useState(false)
  // Phones show search alone until asked, so the numbers stay on screen.
  const extra = expanded ? "" : "max-sm:hidden"

  return (
    <Card aria-labelledby="dashboard-filters-title">
      <CardHeader className="sr-only">
        <CardTitle id="dashboard-filters-title">Dashboard filters</CardTitle>
        <CardDescription id="dashboard-filters-description">
          Filter metrics, prebuilt charts, budgets, and recent activity.
        </CardDescription>
      </CardHeader>
      <CardContent
        className="flex flex-wrap items-end gap-2 p-3"
        aria-describedby="dashboard-filters-description"
      >
        <div className="min-w-0 flex-1 sm:min-w-56 sm:flex-[2_1_16rem]">
          <Label className="sr-only" htmlFor="dashboard-search">
            Search
          </Label>
          <Input
            id="dashboard-search"
            type="search"
            className="h-8"
            value={filters.query}
            placeholder="Search merchant, category, account…"
            onChange={(event) => patch({ query: event.target.value })}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 sm:hidden"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          Filters{activeCount > 0 ? ` (${activeCount})` : ""}
        </Button>
        <div className="hidden basis-full max-sm:block" />
        <div className={cn("min-w-0 flex-1 basis-[9rem]", extra)}>
          <Label className="sr-only" htmlFor="dashboard-category">
            Category
          </Label>
          <Select
            id="dashboard-category"
            className="h-8"
            aria-label="Category"
            value={filters.category || ALL_CATEGORIES}
            onValueChange={(value) => patch({ category: value === ALL_CATEGORIES ? "" : value })}
            options={[
              { value: ALL_CATEGORIES, label: "All categories" },
              ...categories.map((category) => ({ value: category, label: category })),
            ]}
          />
        </div>
        <div className={cn("min-w-0 flex-1 basis-[10rem]", extra)}>
          <Label className="sr-only" htmlFor="dashboard-type">
            Transaction type
          </Label>
          <Select
            id="dashboard-type"
            className="h-8"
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
        </div>
        <div className={cn("min-w-0 flex-1 basis-[9.5rem]", extra)}>
          <Label className="sr-only" htmlFor="dashboard-start">
            Start date
          </Label>
          <DatePicker
            id="dashboard-start"
            className="h-8"
            aria-label="Start date"
            value={filters.startDate}
            placeholder="Start date"
            onChange={(startDate) => patch({ startDate })}
          />
        </div>
        <div className={cn("min-w-0 flex-1 basis-[9.5rem]", extra)}>
          <Label className="sr-only" htmlFor="dashboard-end">
            End date
          </Label>
          <DatePicker
            id="dashboard-end"
            className="h-8"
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
          className={cn("shrink-0", extra)}
          disabled={!hasActiveFilters}
          onClick={() => onChange(defaultFilters)}
        >
          Reset
        </Button>
      </CardContent>
    </Card>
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
  lead,
  extraModules,
}: {
  lead?: React.ReactNode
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

  const scope: Partial<TransactionViewFilters> = {
    search: filters.query,
    transactionType: filters.transactionType,
    from: filters.startDate,
    to: filters.endDate,
  }

  const modules: Record<DashboardModuleId, React.ReactNode> = {
    metrics: (
      <MetricsModule
        transactions={visibleTransactions}
        allDates={filterDashboardTransactions(transactions, {
          ...filters,
          startDate: "",
          endDate: "",
        })}
        range={filters}
      />
    ),
    customCharts: <ChartWorkspace transactions={visibleTransactions} wealth={wealth} />,
    cashflow: <CashFlowSankey transactions={visibleTransactions} scope={scope} />,
    categories: <CategoryModule transactions={visibleTransactions} scope={scope} />,
    totals: <TotalMetricsWidget transactions={visibleTransactions} />,
    monthlyTrends: <MonthlyTrendsWidget transactions={visibleTransactions} />,
    transactions: <RecentWidget transactions={visibleTransactions} />,
    budgetGoals: <BudgetsWidget goals={goals} transactions={visibleTransactions} />,
    imports: <ImportWidget />,
    netWorth: <NetWorthWidget wealth={wealth} />,
    yearReview: <YearReviewSection transactions={visibleTransactions} wealth={wealth} />,
    forecast: extraModules?.forecast ?? null,
    insights: extraModules?.insights ?? null,
  }

  return (
    <div className="grid grid-cols-1 gap-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 hidden text-muted-foreground sm:block">
          Your financial picture, without sending financial data to a server.
        </p>
        <p className="mt-1 text-sm font-medium">{periodLabel(visibleTransactions, filters)}</p>
      </div>
      <div className="min-w-0 lg:sticky lg:top-16 lg:z-30">
        <DashboardFilterPanel transactions={transactions} filters={filters} onChange={setFilters} />
      </div>
      {filters.category ? (
        <>
          <CategoryFocusView
            category={filters.category}
            matched={visibleTransactions}
            inPeriod={filterDashboardTransactions(transactions, { ...filters, category: "" })}
            allDates={filterDashboardTransactions(transactions, {
              ...filters,
              startDate: "",
              endDate: "",
            })}
            startDate={filters.startDate}
            endDate={filters.endDate}
          />
          <RecentWidget transactions={visibleTransactions} />
        </>
      ) : (
        <>
          {lead}
          <DashboardCustomizer renderModule={({ id }) => modules[id]} />
        </>
      )}
    </div>
  )
}
